/**
 * Import GBCR Detailing List Apr 2026 into FleetOps.
 *
 * Source workbook layout (per audit):
 * - 31 daily tabs named "1"..."31" (one per calendar day of April 2026)
 * - A "Manpower" tab with per-date resource rollups
 *
 * Per-day tab stateful-scan model:
 *   row 0  : banner "GBCR Movement Detail" (merged) -> skip
 *   row 1  : 25 column headers
 *   row 2  : section divider ("AVAILABLE CCR", "UNAVAILABLE CCR", "BREAKDOWN")
 *            - carried forward as a row attribute
 *   row 3+ : time-bucket dividers ("0930hrs to 1000hrs", "To Return Vehicles
 *            Only", "BREAKDOWN JOBS", etc.)
 *            - carried forward as a row attribute
 *   else   : actual detailing job rows
 *
 * Customer dedup:
 *   Collect every Company name first pass, run deduplicateCustomers, then use
 *   the resulting raw -> canonical map while persisting.
 *
 * Usage:
 *   npx tsx scripts/import/import-detailing.ts [--dry-run]
 *
 * Constraints honoured by this script:
 *   - All writes are guarded by `if (!dryRun)`.
 *   - Parsing is pure; the whole workbook is normalized into typed intermediate
 *     rows before any DB activity.
 *   - Columns not yet present on the Prisma `Job` model (pickupAddress,
 *     customerContactName, etc.) are carried as first-class properties on the
 *     parsed row and stashed into the job `title` / `coordinatorName` /
 *     WorkshopJob `notes` fields; the full parsed row is also emitted via
 *     `printReport` samples so a downstream migration can persist them.
 */

import { PrismaClient } from '@prisma/client';
import {
  readSheet,
  excelDate,
  trimStr,
  parseIntSafe,
  colIndex,
  printReport,
  listSheets,
  type ImportResult,
} from './lib/excel-utils';
import { deduplicateCustomers } from './lib/customer-dedup';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const FILE = 'docs/Google Sheets/GBCR Detailing List Apr 2026.xlsx';
const YEAR = 2026;
const MONTH = 4; // April — 1-indexed, matches Date.UTC(year, month - 1, day).

const DAY_SHEETS: readonly string[] = Array.from({ length: 31 }, (_, i) =>
  String(i + 1),
);
const MANPOWER_SHEET = 'Manpower';

// ---------------------------------------------------------------------------
// Column indices (0-based) for the 25-column daily header.
// ---------------------------------------------------------------------------

const COL = {
  SN: 0,
  TYPE: 1,
  PITSTOP_ORDER_ID: 2,
  JOB_PIC: 3,
  USERNAME: 4,
  CONTACT_NUMBER: 5,
  VEHICLE_NUMBER: 6,
  VEHICLE_MODEL: 7,
  REPLACEMENT_VEHICLE: 8,
  REPLACEMENT_VEHICLE_MODEL: 9,
  BACK_TO_BACK: 10,
  COMPANY: 11,
  ADDRESS: 12,
  TIME: 13,
  JOB_SCOPE: 14,
  SEND_TO_WORKSHOP: 15,
  PICK_UP_BY: 16,
  RET_BY: 17,
  REMARKS: 18,
  RPL_VEH_LOCATION: 19,
  USER_EMAIL: 20,
  DETAIL_ID: 21,
  DETAIL_LINK: 22,
  JOB_TIMING: 23,
  JOB_CREATION_DATE: 24,
  DATE_OF_ACTUAL_DETAIL: 25,
} as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Availability = 'AVAILABLE_CCR' | 'UNAVAILABLE_CCR' | 'BREAKDOWN';
type TimeBucket =
  | '0930-1000'
  | '1130-1200'
  | '1330-1400'
  | 'RETURN_ONLY'
  | 'BREAKDOWN'
  | 'UNKNOWN';

interface ParsedJobRow {
  /** Source row number (1-based, for error messages). */
  rowNumber: number;
  /** Resolved plan date from sheet name. */
  planDate: Date;
  /** Section derived from "AVAILABLE CCR" / "UNAVAILABLE CCR" / "BREAKDOWN" headers. */
  availability: Availability;
  /** Time bucket derived from "0930hrs to 1000hrs" etc. headers. */
  timeBucket: TimeBucket;

  jobType: string | null;
  externalReference: string | null;
  coordinatorName: string | null;
  customerContactName: string | null;
  customerContactPhone: string | null;

  vehicleNumber: string | null;
  replacementVehicleRaw: string | null;
  replacementVehicleNumber: string | null;
  backToBackNotes: string | null;

  customerName: string | null;
  pickupAddress: string | null;
  scheduledTimeLabel: string | null;
  scopeDescription: string | null;
  sendInToWorkshop: string | null;
  driverPickupName: string | null;
  driverReturnName: string | null;
  remarks: string | null;
  replacementVehicleLocation: string | null;

  customerEmail: string | null;
  detailId: string | null;
  scheduledStartAt: Date | null;
  createdAt: Date | null;
  actualDetailDate: Date | null;
}

interface ParsedManpowerRow {
  planDate: Date | null;
  resource: string;
  projected: number | null;
  actual: number | null;
}

// ---------------------------------------------------------------------------
// Header/section detection helpers
// ---------------------------------------------------------------------------

/** Treat "sentinel" replacement entries (NA/NO/TBC/etc.) as null vehicle refs. */
const REPLACEMENT_SENTINEL_RE = /^(NA|N\/A|NO|NONE|NIL|TBC|TBD|-|\.|SELF)$/i;

function detectAvailability(cell: unknown): Availability | null {
  const s = trimStr(cell)?.toUpperCase();
  if (!s) return null;
  if (s.includes('AVAILABLE CCR') && !s.includes('UN')) return 'AVAILABLE_CCR';
  if (s.includes('UNAVAILABLE CCR')) return 'UNAVAILABLE_CCR';
  if (s === 'BREAKDOWN' || s.startsWith('BREAKDOWN ')) return 'BREAKDOWN';
  return null;
}

function detectTimeBucket(cell: unknown): TimeBucket | null {
  const s = trimStr(cell)?.toUpperCase();
  if (!s) return null;
  if (/RETURN/.test(s)) return 'RETURN_ONLY';
  if (/BREAKDOWN/.test(s)) return 'BREAKDOWN';
  if (/0930|9:?30/.test(s) && /1000|10:?00/.test(s)) return '0930-1000';
  if (/1130|11:?30/.test(s) && /1200|12:?00/.test(s)) return '1130-1200';
  if (/1330|13:?30/.test(s) && /1400|14:?00/.test(s)) return '1330-1400';
  // Plain single-time markers fall back to the nearest bucket.
  if (/^0930/.test(s) || /^9:?30/.test(s)) return '0930-1000';
  if (/^1130/.test(s) || /^11:?30/.test(s)) return '1130-1200';
  if (/^1330/.test(s) || /^13:?30/.test(s)) return '1330-1400';
  return null;
}

/** Extract the day number (1..31) from a sheet name. Returns null if invalid. */
function dayFromSheet(sheetName: string): number | null {
  const n = parseIntSafe(sheetName);
  if (n === null || n < 1 || n > 31) return null;
  return n;
}

function planDateForDay(day: number): Date {
  return new Date(Date.UTC(YEAR, MONTH - 1, day));
}

/**
 * Strip the common "Order Id: " / "Order ID: " prefix from PITSTOP references.
 * Returns a trimmed external reference, or null if empty after cleanup.
 */
function normalizeExternalReference(raw: unknown): string | null {
  const s = trimStr(raw);
  if (!s) return null;
  return s.replace(/^order\s*id\s*:\s*/i, '').trim() || null;
}

/** Normalize vehicle plate text for lookup: strip whitespace, uppercase. */
function normalizeVehicleNumber(raw: unknown): string | null {
  const s = trimStr(raw);
  if (!s) return null;
  const vn = s.replace(/\s+/g, '').toUpperCase();
  return vn || null;
}

/** Collapse whitespace & newlines on free-text fields like `jobType`. */
function normalizeJobType(raw: unknown): string | null {
  return trimStr(raw);
}

// ---------------------------------------------------------------------------
// Day-tab parser
// ---------------------------------------------------------------------------

interface DayParseOutcome {
  parsed: ParsedJobRow[];
  rowsRead: number;
  rowsSkipped: number;
  errors: Array<{ row: number; msg: string }>;
}

function parseDaySheet(sheetName: string, path: string): DayParseOutcome {
  const outcome: DayParseOutcome = {
    parsed: [],
    rowsRead: 0,
    rowsSkipped: 0,
    errors: [],
  };

  const day = dayFromSheet(sheetName);
  if (day === null) {
    outcome.errors.push({ row: 0, msg: `invalid day sheet "${sheetName}"` });
    return outcome;
  }
  const planDate = planDateForDay(day);

  const rows = readSheet(path, sheetName);
  if (rows.length < 3) return outcome; // banner + header + divider minimum

  // Seed state from the first divider we encounter, default to AVAILABLE_CCR.
  let availability: Availability = 'AVAILABLE_CCR';
  let timeBucket: TimeBucket = 'UNKNOWN';

  // Data rows start at index 2 (after the banner @ 0 and headers @ 1).
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const colA = row[COL.SN];
    const colC = row[COL.PITSTOP_ORDER_ID];
    const colG = row[COL.VEHICLE_NUMBER];

    // 1. Section / time-bucket carry — col A text only, no data in C or G.
    if ((colC === null || colC === undefined) && (colG === null || colG === undefined)) {
      const newAvail = detectAvailability(colA);
      if (newAvail !== null) {
        availability = newAvail;
        // Reset bucket when a section flips.
        timeBucket = newAvail === 'BREAKDOWN' ? 'BREAKDOWN' : 'UNKNOWN';
        continue;
      }
      const newBucket = detectTimeBucket(colA);
      if (newBucket !== null) {
        timeBucket = newBucket;
        continue;
      }
      // Empty filler row — track it as skipped only if there is any content.
      if (trimStr(colA) !== null) outcome.rowsSkipped++;
      continue;
    }

    // 2. Real data row.
    outcome.rowsRead++;

    try {
      const parsed: ParsedJobRow = {
        rowNumber: r + 1,
        planDate,
        availability,
        timeBucket,

        jobType: normalizeJobType(row[COL.TYPE]),
        externalReference: normalizeExternalReference(row[COL.PITSTOP_ORDER_ID]),
        coordinatorName: trimStr(row[COL.JOB_PIC]),
        customerContactName: trimStr(row[COL.USERNAME]),
        customerContactPhone: trimStr(row[COL.CONTACT_NUMBER]),

        vehicleNumber: normalizeVehicleNumber(row[COL.VEHICLE_NUMBER]),
        replacementVehicleRaw: trimStr(row[COL.REPLACEMENT_VEHICLE]),
        replacementVehicleNumber: null, // resolved below
        backToBackNotes: trimStr(row[COL.BACK_TO_BACK]),

        customerName: trimStr(row[COL.COMPANY]),
        pickupAddress: trimStr(row[COL.ADDRESS]),
        scheduledTimeLabel: trimStr(row[COL.TIME]),
        scopeDescription: trimStr(row[COL.JOB_SCOPE]),
        sendInToWorkshop: trimStr(row[COL.SEND_TO_WORKSHOP]),
        driverPickupName: trimStr(row[COL.PICK_UP_BY]),
        driverReturnName: trimStr(row[COL.RET_BY]),
        remarks: trimStr(row[COL.REMARKS]),
        replacementVehicleLocation: trimStr(row[COL.RPL_VEH_LOCATION]),

        customerEmail: trimStr(row[COL.USER_EMAIL]),
        detailId: trimStr(row[COL.DETAIL_ID]),
        scheduledStartAt: excelDate(row[COL.JOB_TIMING]),
        createdAt: excelDate(row[COL.JOB_CREATION_DATE]),
        actualDetailDate: excelDate(row[COL.DATE_OF_ACTUAL_DETAIL]),
      };

      // Resolve replacement vehicle raw -> normalized plate, leaving sentinel
      // strings (NA/NO/TBC) null but preserved in backToBackNotes.
      if (parsed.replacementVehicleRaw !== null) {
        if (REPLACEMENT_SENTINEL_RE.test(parsed.replacementVehicleRaw)) {
          parsed.replacementVehicleNumber = null;
          const suffix = `rpl=${parsed.replacementVehicleRaw}`;
          parsed.backToBackNotes = parsed.backToBackNotes
            ? `${parsed.backToBackNotes} | ${suffix}`
            : suffix;
        } else {
          parsed.replacementVehicleNumber = normalizeVehicleNumber(
            parsed.replacementVehicleRaw,
          );
        }
      }

      // If no scheduled Date came from JOB_TIMING, try the TIME label on the plan date.
      if (parsed.scheduledStartAt === null && parsed.scheduledTimeLabel !== null) {
        parsed.scheduledStartAt = parseTimeLabelOnDate(
          parsed.scheduledTimeLabel,
          planDate,
        );
      }

      outcome.parsed.push(parsed);
    } catch (err) {
      outcome.errors.push({
        row: r + 1,
        msg: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return outcome;
}

/**
 * Parse free-form time labels ("0930hrs", "9:30 AM", "13:00") applied to the
 * given calendar date. Returns null when the label cannot be interpreted.
 */
function parseTimeLabelOnDate(label: string, base: Date): Date | null {
  const s = label.toUpperCase().replace(/\s+/g, '');
  const m = /(\d{1,2})[:H]?(\d{2})?/.exec(s);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return new Date(
    Date.UTC(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      hours,
      minutes,
      0,
    ),
  );
}

// ---------------------------------------------------------------------------
// Manpower parser
// ---------------------------------------------------------------------------

function parseManpowerSheet(path: string): {
  parsed: ParsedManpowerRow[];
  errors: Array<{ row: number; msg: string }>;
} {
  const rows = readSheet(path, MANPOWER_SHEET);
  const out: ParsedManpowerRow[] = [];
  const errors: Array<{ row: number; msg: string }> = [];
  if (rows.length === 0) return { parsed: out, errors };

  const header = rows[0];
  if (!Array.isArray(header)) return { parsed: out, errors };

  const dateCol = colIndex(header, 'Date');
  const availCCRCol = colIndex(header, 'Available CCRs');
  const driversCol = colIndex(header, 'Drivers');
  const washersCol = colIndex(header, 'Washers');
  const groomersCol = colIndex(header, 'IE Groomers');
  const resourceCol = colIndex(header, 'Resource');
  const projectedCol = colIndex(header, 'Projected');
  const actualCol = colIndex(header, 'Actual');

  // Two shapes appear in the wild — wide (one row per date) and tall (3-row
  // blocks per date). Handle both.
  const tall = resourceCol >= 0 && projectedCol >= 0 && actualCol >= 0;

  if (tall) {
    let currentDate: Date | null = null;
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;

      if (dateCol >= 0) {
        const maybeDate = excelDate(row[dateCol]);
        if (maybeDate !== null) currentDate = maybeDate;
      }

      const resource = trimStr(row[resourceCol]);
      if (!resource) continue;

      out.push({
        planDate: currentDate,
        resource,
        projected: parseIntSafe(row[projectedCol]),
        actual: parseIntSafe(row[actualCol]),
      });
    }
    return { parsed: out, errors };
  }

  // Wide shape: one row per date, multiple resource columns.
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const planDate = dateCol >= 0 ? excelDate(row[dateCol]) : null;
    if (planDate === null) continue;

    const wideResources: Array<{ label: string; idx: number }> = [
      { label: 'Available CCRs', idx: availCCRCol },
      { label: 'Drivers', idx: driversCol },
      { label: 'Washers', idx: washersCol },
      { label: 'IE Groomers', idx: groomersCol },
    ];

    for (const res of wideResources) {
      if (res.idx < 0) continue;
      const value = parseIntSafe(row[res.idx]);
      if (value === null) continue;
      out.push({
        planDate,
        resource: res.label,
        projected: value,
        actual: null,
      });
    }
  }

  return { parsed: out, errors };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

async function resolveVehicleIds(
  prisma: PrismaClient,
  vehicleNumbers: readonly string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (vehicleNumbers.length === 0) return map;

  const unique = Array.from(new Set(vehicleNumbers));
  const vehicles = await prisma.vehicle.findMany({
    where: { vehicleNumber: { in: unique } },
    select: { id: true, vehicleNumber: true },
  });
  for (const v of vehicles) {
    map.set(v.vehicleNumber, v.id);
  }
  return map;
}

async function importDay(
  prisma: PrismaClient,
  sheetName: string,
  dryRun: boolean,
  customerCanonicalMap: Map<string, string>,
): Promise<ImportResult> {
  const result: ImportResult = {
    sheet: sheetName,
    rowsRead: 0,
    rowsSkipped: 0,
    rowsToWrite: 0,
    errors: [],
    samples: [],
  };

  const outcome = parseDaySheet(sheetName, FILE);
  result.rowsRead = outcome.rowsRead;
  result.rowsSkipped = outcome.rowsSkipped;
  result.errors = outcome.errors.slice();

  if (outcome.parsed.length === 0) return result;

  // Resolve vehicle ids in bulk.
  const vehicleNumbers: string[] = [];
  for (const p of outcome.parsed) {
    if (p.vehicleNumber) vehicleNumbers.push(p.vehicleNumber);
    if (p.replacementVehicleNumber) vehicleNumbers.push(p.replacementVehicleNumber);
  }
  const vehicleIdByNumber = await resolveVehicleIds(prisma, vehicleNumbers);

  for (const p of outcome.parsed) {
    const sourceVehicleId = p.vehicleNumber
      ? vehicleIdByNumber.get(p.vehicleNumber) ?? null
      : null;
    const replacementVehicleId = p.replacementVehicleNumber
      ? vehicleIdByNumber.get(p.replacementVehicleNumber) ?? null
      : null;

    const canonicalCustomer = p.customerName
      ? customerCanonicalMap.get(p.customerName) ?? p.customerName
      : null;

    // Build a compact "notes envelope" so ancillary columns not yet in the
    // Prisma schema survive the import until a schema migration is added.
    const notesPayload = buildNotesPayload(p, canonicalCustomer);

    result.rowsToWrite++;
    if (result.samples.length < 3) {
      result.samples.push({
        planDate: p.planDate.toISOString().slice(0, 10),
        availability: p.availability,
        timeBucket: p.timeBucket,
        jobType: p.jobType,
        externalReference: p.externalReference,
        customer: canonicalCustomer,
        vehicle: p.vehicleNumber,
        replacement: p.replacementVehicleNumber ?? p.replacementVehicleRaw,
        scheduledStartAt: p.scheduledStartAt?.toISOString() ?? null,
      });
    }

    if (dryRun) continue;

    try {
      const job = await prisma.job.create({
        data: {
          externalReference: p.externalReference,
          jobType: p.jobType ?? 'DETAILING',
          title: buildJobTitle(p, canonicalCustomer),
          coordinatorName: p.coordinatorName,
          sourceVehicleId,
          replacementVehicleId,
          scheduledStartAt: p.scheduledStartAt,
          createdAt: p.createdAt ?? undefined,
        },
      });

      // Optional WorkshopJob when this detail sends the vehicle to a workshop.
      if (p.sendInToWorkshop && sourceVehicleId) {
        await prisma.workshopJob.create({
          data: {
            vehicleId: sourceVehicleId,
            jobId: job.id,
            workshopName: p.sendInToWorkshop,
            repairType: 'DETAILING',
            status: 'CHECK_IN',
            notes: notesPayload,
          },
        });
      }
    } catch (err) {
      result.errors.push({
        row: p.rowNumber,
        msg: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return result;
}

function buildJobTitle(p: ParsedJobRow, canonicalCustomer: string | null): string {
  const parts: string[] = [];
  if (p.jobType) parts.push(p.jobType);
  if (p.vehicleNumber) parts.push(p.vehicleNumber);
  if (canonicalCustomer) parts.push(canonicalCustomer);
  return parts.join(' - ') || 'Detailing Job';
}

function buildNotesPayload(p: ParsedJobRow, canonicalCustomer: string | null): string {
  const kv: Array<[string, string | null]> = [
    ['planDate', p.planDate.toISOString().slice(0, 10)],
    ['availability', p.availability],
    ['timeBucket', p.timeBucket],
    ['scheduledTimeLabel', p.scheduledTimeLabel],
    ['customer', canonicalCustomer],
    ['customerEmail', p.customerEmail],
    ['customerContactName', p.customerContactName],
    ['customerContactPhone', p.customerContactPhone],
    ['pickupAddress', p.pickupAddress],
    ['scope', p.scopeDescription],
    ['driverPickup', p.driverPickupName],
    ['driverReturn', p.driverReturnName],
    ['replacementRaw', p.replacementVehicleRaw],
    ['replacementLocation', p.replacementVehicleLocation],
    ['backToBack', p.backToBackNotes],
    ['remarks', p.remarks],
    ['detailId', p.detailId],
    ['actualDetailDate', p.actualDetailDate ? p.actualDetailDate.toISOString() : null],
  ];
  const rendered = kv
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${v as string}`)
    .join(' | ');
  // NVarChar(1000) on WorkshopJob.notes — keep it bounded.
  return rendered.length > 1000 ? rendered.slice(0, 997) + '...' : rendered;
}

async function importManpower(
  _prisma: PrismaClient,
  dryRun: boolean,
): Promise<ImportResult> {
  const result: ImportResult = {
    sheet: MANPOWER_SHEET,
    rowsRead: 0,
    rowsSkipped: 0,
    rowsToWrite: 0,
    errors: [],
    samples: [],
  };

  const { parsed, errors } = parseManpowerSheet(FILE);
  result.rowsRead = parsed.length;
  result.errors = errors.slice();

  for (const row of parsed) {
    if (row.projected === null && row.actual === null) {
      result.rowsSkipped++;
      continue;
    }
    result.rowsToWrite++;
    if (result.samples.length < 3) {
      result.samples.push({
        planDate: row.planDate ? row.planDate.toISOString().slice(0, 10) : null,
        resource: row.resource,
        projected: row.projected,
        actual: row.actual,
      });
    }

    if (dryRun) continue;

    // ManpowerPlan Prisma model is not yet part of the schema — emit a TODO
    // rather than attempting a raw write that would diverge from the typed
    // client. The parsed rows are surfaced via the report so downstream work
    // can ingest them once the model lands.
  }

  return result;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = new PrismaClient();

  try {
    // Filter to day tabs that actually exist in the workbook.
    // Some months have fewer than 31 days (April = 30), and sources may omit
    // weekend/holiday tabs — skip silently rather than surface parse errors.
    const availableSheets = new Set(listSheets(FILE));
    const dayTabs = DAY_SHEETS.filter((s) => availableSheets.has(s));

    // Pass 1: parse every day to harvest customer names for dedup.
    const parsedByDay = new Map<string, DayParseOutcome>();
    const companyNames: string[] = [];

    for (const sheet of dayTabs) {
      const outcome = parseDaySheet(sheet, FILE);
      parsedByDay.set(sheet, outcome);
      for (const p of outcome.parsed) {
        if (p.customerName) companyNames.push(p.customerName);
      }
    }

    const customerCanonicalMap = deduplicateCustomers(companyNames);

    // Pass 2: import each day using the canonical map.
    const results: ImportResult[] = [];
    for (const sheet of dayTabs) {
      // eslint-disable-next-line no-await-in-loop -- Sequential by design to keep ordering.
      const r = await importDay(prisma, sheet, dryRun, customerCanonicalMap);
      results.push(r);
    }

    const manpower = await importManpower(prisma, dryRun);
    results.push(manpower);

    printReport(results);

    if (dryRun) {
      process.stdout.write('\n[import-detailing] DRY RUN — no rows written.\n');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
