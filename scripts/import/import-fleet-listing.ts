/**
 * Import CCE Fleet Listing workbook into fleetops-command-center.
 *
 * Source workbook: `docs/Google Sheets/CCE fleet Listing.xlsx`
 * ~33 sheets, ~1580 vehicles. The canonical vehicle roster lives on the
 * `Fleet Listing` tab; every other sheet augments one of the detail models.
 *
 * Usage:
 *   npx tsx scripts/import/import-fleet-listing.ts            # dry run
 *   npx tsx scripts/import/import-fleet-listing.ts --commit   # write to DB
 *
 * Design notes:
 * - Every handler is dry-run-safe: Prisma writes are guarded by
 *   `if (!args.dryRun)` and the entire function returns an {@link ImportResult}
 *   so the final report is consistent whether we committed or not.
 * - Row mapping follows the header → camelCase Prisma field convention. Headers
 *   are looked up via {@link colIndex} so the import survives header
 *   reordering and minor whitespace churn.
 * - FK resolution to `Vehicle.id` uses a single in-memory map keyed by
 *   trimmed, upper-cased `vehicleNumber` — see {@link loadVehicleIdMap}. Rows
 *   that cannot be resolved are pushed into `ImportResult.errors` rather than
 *   silently dropped.
 * - Four models referenced in the spec (`AdBlueUsage`, `SparePartHold`,
 *   `ServicingCannotMissRule`, `VehicleCampaign`) are not yet generated in the
 *   Prisma client. Their handlers parse rows and stage them for logging, but
 *   skip the DB write until `prisma/schema.draft.prisma` is applied. The
 *   relevant Prisma calls are marked with `TODO(prisma-draft)`.
 */

import { PrismaClient } from '@prisma/client';

import {
  readSheet,
  excelDate,
  trimStr,
  parseIntSafe,
  parseDecimal,
  nullIfError,
  colIndex,
  printReport,
  chunk,
  listSheets,
  type ImportResult,
} from './lib/excel-utils';

const FILE = 'docs/Google Sheets/CCE fleet Listing.xlsx';
const prisma = new PrismaClient();

/** CLI flags parsed in {@link main}. */
interface Args {
  /** When `true`, no DB writes are performed and handlers only emit samples. */
  dryRun: boolean;
}

/** Map of uppercased `vehicleNumber` → `Vehicle.id`, built once per run. */
type VehicleIdMap = Map<string, string>;

/** Batch size for Prisma `createMany` / transactional inserts. */
const WRITE_BATCH = 100;

/** Number of parsed rows retained per sheet for dry-run verification. */
const SAMPLE_LIMIT = 5;

/* -------------------------------------------------------------------------- */
/* Shared helpers                                                             */
/* -------------------------------------------------------------------------- */

/** Normalize a vehicle number for joins (uppercase, collapsed whitespace). */
function keyVehicle(v: unknown): string | null {
  const s = trimStr(v);
  return s ? s.toUpperCase() : null;
}

/**
 * Build a `vehicleNumber → id` map for all existing fleet vehicles.
 *
 * Each sub-sheet handler uses this to resolve the `vehicleId` foreign key
 * without hammering the DB per-row. The map is built *after* the
 * `Fleet Listing` import so newly-upserted vehicles are visible.
 */
async function loadVehicleIdMap(): Promise<VehicleIdMap> {
  const rows = await prisma.vehicle.findMany({
    select: { id: true, vehicleNumber: true },
  });
  const map: VehicleIdMap = new Map();
  for (const r of rows) {
    const k = keyVehicle(r.vehicleNumber);
    if (k) map.set(k, r.id);
  }
  return map;
}

/** Construct an empty {@link ImportResult}. */
function emptyResult(sheet: string): ImportResult {
  return { sheet, rowsRead: 0, rowsSkipped: 0, rowsToWrite: 0, errors: [], samples: [] };
}

/** Push a sample onto the result while respecting {@link SAMPLE_LIMIT}. */
function pushSample(result: ImportResult, sample: unknown): void {
  if (result.samples.length < SAMPLE_LIMIT) result.samples.push(sample);
}

/* -------------------------------------------------------------------------- */
/* Fleet Listing → Vehicle (upsert)                                           */
/* -------------------------------------------------------------------------- */

/**
 * Import the canonical `Fleet Listing` sheet into `Vehicle`.
 *
 * Returns a single-element array for symmetry with the other handlers; callers
 * can concat it directly into the aggregate results list.
 */
async function importFleetListing(args: Args): Promise<ImportResult[]> {
  const sheetName = 'Fleet Listing';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return [result];

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cCustomer = colIndex(header, 'Customer Name');
  const cModel = colIndex(header, 'Model');
  const cVehicleType = colIndex(header, 'Vehicle Type');
  const cCceCustomer = colIndex(header, 'CCE Customer');
  const cBackupCce = colIndex(header, 'Back Up CCE');
  const cWorkshop = colIndex(header, 'Workshop');

  // TODO(fleet-listing): the `Fleet Listing` sheet carries ~50 columns. The
  // `Vehicle` model currently exposes a core subset (model, vehicleType,
  // customerName, cce/backup owners, workshop). Additional columns — RegDate,
  // Contract dates, LTA open/due, servicing intervals, Remarks 1/2, key flags
  // — should either (a) extend `Vehicle` via `schema.draft.prisma` or (b) be
  // routed into their dedicated child tables (Lta/Fmp/Key/etc.) below.

  type VehicleUpsert = {
    vehicleNumber: string;
    model: string;
    vehicleType: string | null;
    customerName: string | null;
    cceOwner: string | null;
    backupOwner: string | null;
    workshopPreference: string | null;
  };

  const staged: VehicleUpsert[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2; // 1-based, accounting for header

    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }

    const model = trimStr(row[cModel]);
    if (!model) {
      result.errors.push({ row: rowNum, msg: `Missing Model for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }

    const record: VehicleUpsert = {
      vehicleNumber,
      model,
      vehicleType: cVehicleType >= 0 ? trimStr(row[cVehicleType]) : null,
      customerName: cCustomer >= 0 ? trimStr(row[cCustomer]) : null,
      cceOwner: cCceCustomer >= 0 ? trimStr(row[cCceCustomer]) : null,
      backupOwner: cBackupCce >= 0 ? trimStr(row[cBackupCce]) : null,
      workshopPreference: cWorkshop >= 0 ? trimStr(row[cWorkshop]) : null,
    };

    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.$transaction(
          batch.map((v) =>
            prisma.vehicle.upsert({
              where: { vehicleNumber: v.vehicleNumber },
              update: {
                model: v.model,
                vehicleType: v.vehicleType,
                customerName: v.customerName,
                cceOwner: v.cceOwner,
                backupOwner: v.backupOwner,
                workshopPreference: v.workshopPreference,
              },
              create: {
                vehicleNumber: v.vehicleNumber,
                model: v.model,
                vehicleType: v.vehicleType,
                customerName: v.customerName,
                cceOwner: v.cceOwner,
                backupOwner: v.backupOwner,
                workshopPreference: v.workshopPreference,
                fleetSource: 'CCE_WORKBOOK',
              },
            }),
          ),
        );
      } catch (err) {
        result.errors.push({ row: -1, msg: `Vehicle batch failed: ${String(err)}` });
      }
    }
  }

  return [result];
}

/* -------------------------------------------------------------------------- */
/* LTA Inspection (07 APR 2026) → LtaInspection                               */
/* -------------------------------------------------------------------------- */

async function importLtaInspection(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  // Sheet name includes a date suffix that changes each export
  // (e.g. "LTA Inspection (07 APR 2026)", "LTA Inspection (16 APR 2026)").
  // Match by prefix so the importer tolerates updates.
  const allSheets = listSheets(FILE);
  const sheetName =
    allSheets.find((n) => n.startsWith('LTA Inspection')) ??
    'LTA Inspection (07 APR 2026)';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cStatus = colIndex(header, 'Status');
  const cOpenDate = colIndex(header, 'LTA Inspection Open Date');
  const cDueDate = colIndex(header, 'LTA Inspection Due Date');
  const cDaysLeft = colIndex(header, 'Days Left');
  const cRemarks = colIndex(header, 'Remarks');

  type LtaInsert = {
    vehicleId: string;
    vehicleNumber: string;
    status: string | null;
    inspectionOpenDate: Date | null;
    inspectionDueDate: Date | null;
    daysLeft: number | null;
    remarks: string | null;
  };

  const staged: LtaInsert[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }

    const record: LtaInsert = {
      vehicleId,
      vehicleNumber,
      status: cStatus >= 0 ? trimStr(row[cStatus]) : null,
      inspectionOpenDate: cOpenDate >= 0 ? excelDate(row[cOpenDate]) : null,
      inspectionDueDate: cDueDate >= 0 ? excelDate(row[cDueDate]) : null,
      daysLeft: cDaysLeft >= 0 ? parseIntSafe(row[cDaysLeft]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };

    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.ltaInspection.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `LtaInspection batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Accident Backlog + Accident Repair Done → AccidentCase                     */
/* -------------------------------------------------------------------------- */

async function importAccidentCases(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const result = emptyResult('Accident Backlog + Accident Repair Done');

  for (const sheetName of ['Accident Backlog', 'Accident Repair Done'] as const) {
    const matrix = readSheet(FILE, sheetName);
    if (matrix.length < 2) continue;

    const header = (matrix[0] ?? []) as unknown[];
    const dataRows = matrix.slice(1);
    result.rowsRead += dataRows.length;

    const cVehicleNo = colIndex(header, 'VehicleNo');
    const cMxAccidentNo = colIndex(header, 'MX Accident No');
    const cDateOfAccident = colIndex(header, 'Date Of Accident');
    const cClaimType = colIndex(header, 'Claim Type');
    const cDescription = colIndex(header, 'Description');
    const cWorkshop = colIndex(header, 'Workshop');
    const cMxStatus = colIndex(header, 'MX Status');
    const cRemarks = colIndex(header, 'Remarks');

    type AccidentInsert = {
      vehicleId: string;
      vehicleNumber: string;
      mxAccidentNo: string | null;
      dateOfAccident: string | null;
      claimType: string | null;
      description: string | null;
      workshop: string | null;
      mxStatus: string | null;
      remarks: string | null;
    };

    const staged: AccidentInsert[] = [];
    for (let i = 0; i < dataRows.length; i += 1) {
      const row = (dataRows[i] ?? []) as unknown[];
      const rowNum = i + 2;
      const vehicleNumber = trimStr(row[cVehicleNo]);
      if (!vehicleNumber) {
        result.rowsSkipped += 1;
        continue;
      }
      const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
      if (!vehicleId) {
        result.errors.push({
          row: rowNum,
          msg: `[${sheetName}] No Vehicle for ${vehicleNumber}`,
        });
        result.rowsSkipped += 1;
        continue;
      }
      const record: AccidentInsert = {
        vehicleId,
        vehicleNumber,
        mxAccidentNo: cMxAccidentNo >= 0 ? trimStr(row[cMxAccidentNo]) : null,
        dateOfAccident: cDateOfAccident >= 0 ? trimStr(row[cDateOfAccident]) : null,
        claimType: cClaimType >= 0 ? trimStr(row[cClaimType]) : null,
        description: cDescription >= 0 ? trimStr(row[cDescription]) : null,
        workshop: cWorkshop >= 0 ? trimStr(row[cWorkshop]) : null,
        mxStatus: cMxStatus >= 0 ? trimStr(row[cMxStatus]) : null,
        remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
      };
      staged.push(record);
      pushSample(result, { sheet: sheetName, ...record });
    }

    result.rowsToWrite += staged.length;

    if (!args.dryRun && staged.length > 0) {
      for (const batch of chunk(staged, WRITE_BATCH)) {
        try {
          await prisma.accidentCase.createMany({ data: batch });
        } catch (err) {
          result.errors.push({
            row: -1,
            msg: `[${sheetName}] AccidentCase batch failed: ${String(err)}`,
          });
        }
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* VEP + Malaysia VEP → VepRecord                                             */
/* -------------------------------------------------------------------------- */

async function importVep(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const result = emptyResult('VEP + Malaysia VEP');

  // --- VEP (Singapore) → VepRecord ---
  {
    const matrix = readSheet(FILE, 'VEP');
    if (matrix.length >= 2) {
      const header = (matrix[0] ?? []) as unknown[];
      const dataRows = matrix.slice(1);
      result.rowsRead += dataRows.length;

      const cVehicleNo = colIndex(header, 'VehicleNo');
      const cJpjStatus = colIndex(header, 'JPJ Status');
      const cNeedInstall = colIndex(header, 'Need Install');
      const cStatus = colIndex(header, 'Status');
      const cArrangeDate = colIndex(header, 'Arrange Date');
      const cRemarks = colIndex(header, 'Remarks');

      type VepInsert = {
        vehicleId: string;
        vehicleNumber: string;
        jpjStatus: string | null;
        needInstall: string | null;
        status: string | null;
        arrangeDate: string | null;
        remarks: string | null;
      };

      const staged: VepInsert[] = [];
      for (let i = 0; i < dataRows.length; i += 1) {
        const row = (dataRows[i] ?? []) as unknown[];
        const rowNum = i + 2;
        const vehicleNumber = trimStr(row[cVehicleNo]);
        if (!vehicleNumber) {
          result.rowsSkipped += 1;
          continue;
        }
        const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
        if (!vehicleId) {
          result.errors.push({ row: rowNum, msg: `[VEP] No Vehicle for ${vehicleNumber}` });
          result.rowsSkipped += 1;
          continue;
        }
        const record: VepInsert = {
          vehicleId,
          vehicleNumber,
          jpjStatus: cJpjStatus >= 0 ? trimStr(row[cJpjStatus]) : null,
          needInstall: cNeedInstall >= 0 ? trimStr(row[cNeedInstall]) : null,
          status: cStatus >= 0 ? trimStr(row[cStatus]) : null,
          arrangeDate: cArrangeDate >= 0 ? trimStr(row[cArrangeDate]) : null,
          remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
        };
        staged.push(record);
        pushSample(result, { sheet: 'VEP', ...record });
      }

      result.rowsToWrite += staged.length;

      if (!args.dryRun && staged.length > 0) {
        for (const batch of chunk(staged, WRITE_BATCH)) {
          try {
            await prisma.vepRecord.createMany({ data: batch });
          } catch (err) {
            result.errors.push({ row: -1, msg: `VepRecord batch failed: ${String(err)}` });
          }
        }
      }
    }
  }

  // --- Malaysia VEP → MalaysiaVep ---
  {
    const matrix = readSheet(FILE, 'Malaysia VEP');
    if (matrix.length >= 2) {
      const header = (matrix[0] ?? []) as unknown[];
      const dataRows = matrix.slice(1);
      result.rowsRead += dataRows.length;

      const cVehicleNo = colIndex(header, 'VehicleNo');
      const cVehicleType = colIndex(header, 'Vehicle Type');
      const cOwnerCategory = colIndex(header, 'Owner Category');
      const cStatus = colIndex(header, 'Status');
      const cVepStatus = colIndex(header, 'VEP Status');
      const cPaymentDate = colIndex(header, 'Payment Date');
      const cExpiryDate = colIndex(header, 'Expiry Date');

      type MyVepInsert = {
        vehicleNumber: string;
        vehicleType: string | null;
        ownerCategory: string | null;
        status: string | null;
        vepStatus: string | null;
        paymentDate: string | null;
        expiryDate: string | null;
      };

      const staged: MyVepInsert[] = [];
      for (let i = 0; i < dataRows.length; i += 1) {
        const row = (dataRows[i] ?? []) as unknown[];
        const vehicleNumber = trimStr(row[cVehicleNo]);
        if (!vehicleNumber) {
          result.rowsSkipped += 1;
          continue;
        }
        const record: MyVepInsert = {
          vehicleNumber,
          vehicleType: cVehicleType >= 0 ? trimStr(row[cVehicleType]) : null,
          ownerCategory: cOwnerCategory >= 0 ? trimStr(row[cOwnerCategory]) : null,
          status: cStatus >= 0 ? trimStr(row[cStatus]) : null,
          vepStatus: cVepStatus >= 0 ? trimStr(row[cVepStatus]) : null,
          paymentDate: cPaymentDate >= 0 ? trimStr(row[cPaymentDate]) : null,
          expiryDate: cExpiryDate >= 0 ? trimStr(row[cExpiryDate]) : null,
        };
        staged.push(record);
        pushSample(result, { sheet: 'Malaysia VEP', ...record });
      }

      result.rowsToWrite += staged.length;

      if (!args.dryRun && staged.length > 0) {
        for (const batch of chunk(staged, WRITE_BATCH)) {
          try {
            await prisma.malaysiaVep.createMany({ data: batch });
          } catch (err) {
            result.errors.push({
              row: -1,
              msg: `MalaysiaVep batch failed: ${String(err)}`,
            });
          }
        }
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* OBU + Agent OBU → ObuRecord (OBU Working is explicitly skipped)            */
/* -------------------------------------------------------------------------- */

async function importObu(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const result = emptyResult('OBU + Agent OBU');

  for (const sheetName of ['OBU', 'Agent OBU'] as const) {
    const matrix = readSheet(FILE, sheetName);
    if (matrix.length < 2) continue;

    const header = (matrix[0] ?? []) as unknown[];
    const dataRows = matrix.slice(1);
    result.rowsRead += dataRows.length;

    const cVehicleNo = colIndex(header, 'VehicleNo');
    const cObuLabel = colIndex(header, 'OBU');
    const cInstallDate = colIndex(header, 'Install Date');
    const cInstalledBy = colIndex(header, 'Installed By');
    const cLocation = colIndex(header, 'Location');
    const cSortStatus = colIndex(header, 'Sort Status');
    const cArrangeDate = colIndex(header, 'Arrange Date');
    const cCashCardReceived = colIndex(header, 'Cash Card Received');

    type ObuInsert = {
      vehicleId: string;
      vehicleNumber: string;
      obuLabel: string | null;
      installDate: string | null;
      installedBy: string | null;
      location: string | null;
      sortStatus: string | null;
      arrangeDate: string | null;
      cashCardReceived: string | null;
    };

    const staged: ObuInsert[] = [];
    for (let i = 0; i < dataRows.length; i += 1) {
      const row = (dataRows[i] ?? []) as unknown[];
      const rowNum = i + 2;
      const vehicleNumber = trimStr(row[cVehicleNo]);
      if (!vehicleNumber) {
        result.rowsSkipped += 1;
        continue;
      }
      const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
      if (!vehicleId) {
        result.errors.push({
          row: rowNum,
          msg: `[${sheetName}] No Vehicle for ${vehicleNumber}`,
        });
        result.rowsSkipped += 1;
        continue;
      }
      const record: ObuInsert = {
        vehicleId,
        vehicleNumber,
        obuLabel: cObuLabel >= 0 ? trimStr(row[cObuLabel]) : null,
        installDate: cInstallDate >= 0 ? trimStr(row[cInstallDate]) : null,
        installedBy: cInstalledBy >= 0 ? trimStr(row[cInstalledBy]) : sheetName === 'Agent OBU' ? 'AGENT' : null,
        location: cLocation >= 0 ? trimStr(row[cLocation]) : null,
        sortStatus: cSortStatus >= 0 ? trimStr(row[cSortStatus]) : null,
        arrangeDate: cArrangeDate >= 0 ? trimStr(row[cArrangeDate]) : null,
        cashCardReceived: cCashCardReceived >= 0 ? trimStr(row[cCashCardReceived]) : null,
      };
      staged.push(record);
      pushSample(result, { sheet: sheetName, ...record });
    }

    result.rowsToWrite += staged.length;

    if (!args.dryRun && staged.length > 0) {
      for (const batch of chunk(staged, WRITE_BATCH)) {
        try {
          await prisma.obuRecord.createMany({ data: batch });
        } catch (err) {
          result.errors.push({
            row: -1,
            msg: `[${sheetName}] ObuRecord batch failed: ${String(err)}`,
          });
        }
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* OBU + Agent OBU → ObuInstall (NEW consolidated model with `vendor` enum)   */
/*                                                                            */
/* The `OBU` sheet fans out per-vendor status columns (e.g. `SM Indeco Done`, */
/* `DPS Done`, …). For each vehicle × vendor cell that is non-null AND not an */
/* Excel error, we emit one `ObuInstall` row with the vendor code + parsed    */
/* install date. `OBU Working` is an explicit duplicate of `OBU` and is       */
/* skipped. `Agent OBU` contributes additional vendor=AGENT rows; results are */
/* deduped on (vehicleNumber, vendor, installDate) to honor the              */
/* `@@unique([vehicleNumber, vendor, installDate])` constraint.              */
/* -------------------------------------------------------------------------- */

/** Vendor enum values accepted by `ObuInstall.vendor`. */
type ObuVendor =
  | 'SM_INDECO'
  | 'DPS'
  | 'AGENT'
  | 'AUTOVALUE'
  | 'SM_ESTEEM'
  | 'RAEBURN';

/**
 * Vendor column mapping for the `OBU` sheet.
 *
 * Each entry lists the canonical header plus a few fallback spellings we have
 * observed in prior exports (e.g. `Indeco HQ Done` was an early alias for
 * `SM Indeco Done`). Fallbacks are tried in order; the first matching header
 * wins. Unknown vendor columns are logged as warnings by the handler.
 */
const OBU_VENDOR_COLUMNS: ReadonlyArray<{
  vendor: ObuVendor;
  headers: readonly string[];
}> = [
  { vendor: 'SM_INDECO', headers: ['SM Indeco Done', 'Indeco HQ Done', 'SM Indeco', 'Indeco Done'] },
  { vendor: 'DPS', headers: ['DPS Done', 'DPS'] },
  { vendor: 'AGENT', headers: ['Agent Done', 'Agent'] },
  { vendor: 'AUTOVALUE', headers: ['AutoValue Done', 'Auto Value Done', 'AutoValue'] },
  { vendor: 'SM_ESTEEM', headers: ['Esteem Done', 'SM Esteem Done', 'SM Esteem'] },
  { vendor: 'RAEBURN', headers: ['Raeburn Done', 'Raeburn'] },
];

/** Resolve the first matching column index for any of the candidate headers. */
function resolveVendorColumn(header: unknown[], headers: readonly string[]): number {
  for (const h of headers) {
    const idx = colIndex(header, h);
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * Key used for dedup across OBU + Agent OBU outputs. `installDate` is encoded
 * as ISO-8601 (or `null`) so the tuple matches the DB unique index exactly.
 */
function obuDedupKey(
  vehicleNumber: string,
  vendor: ObuVendor,
  installDate: Date | null,
): string {
  return `${vehicleNumber.toUpperCase()}|${vendor}|${installDate ? installDate.toISOString() : 'null'}`;
}

/** Row shape staged for `prisma.obuInstall.createMany`. */
interface ObuInstallInsert {
  vehicleId: string | null;
  vehicleNumber: string;
  vendor: ObuVendor;
  installDate: Date | null;
  installedBy: string | null;
  status: string | null;
  remarks: string | null;
  sourceWorkbook: string;
}

async function importObuInstalls(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const result = emptyResult('OBU Installs (consolidated)');

  const staged: ObuInstallInsert[] = [];
  const seen = new Set<string>();

  // ---------------------------------------------------------------- OBU sheet
  {
    const sheetName = 'OBU';
    const matrix = readSheet(FILE, sheetName);
    if (matrix.length >= 2) {
      const header = (matrix[0] ?? []) as unknown[];
      const dataRows = matrix.slice(1);
      result.rowsRead += dataRows.length;

      const cVehicleNo = colIndex(header, 'VehicleNo');
      if (cVehicleNo < 0) {
        result.errors.push({
          row: 1,
          msg: `[OBU] Missing "VehicleNo" header — unable to key rows by vehicle`,
        });
      }

      // Resolve each vendor column once per sheet.
      const vendorCols: Array<{ vendor: ObuVendor; idx: number }> = [];
      for (const entry of OBU_VENDOR_COLUMNS) {
        const idx = resolveVendorColumn(header, entry.headers);
        if (idx < 0) {
          result.errors.push({
            row: 1,
            msg: `[OBU] No column found for vendor=${entry.vendor} (tried: ${entry.headers.join(', ')})`,
          });
          continue;
        }
        vendorCols.push({ vendor: entry.vendor, idx });
      }

      // Warn on unknown "... Done" columns so we can extend the vendor list.
      const knownIdxs = new Set(vendorCols.map((v) => v.idx));
      for (let i = 0; i < header.length; i += 1) {
        const label = trimStr(header[i]);
        if (!label) continue;
        if (!/ Done\b/i.test(label)) continue;
        if (knownIdxs.has(i)) continue;
        result.errors.push({
          row: 1,
          msg: `[OBU] Unknown vendor column "${label}" at index ${i} — not mapped to ObuVendor`,
        });
      }

      for (let i = 0; i < dataRows.length; i += 1) {
        const row = (dataRows[i] ?? []) as unknown[];
        const rowNum = i + 2;
        const vehicleNumber = cVehicleNo >= 0 ? trimStr(row[cVehicleNo]) : null;
        if (!vehicleNumber) {
          result.rowsSkipped += 1;
          continue;
        }
        const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '') ?? null;

        for (const { vendor, idx } of vendorCols) {
          const cell = row[idx];
          // `nullIfError` strips Excel error sentinels (#N/A, #REF!, …).
          const cleaned = nullIfError(cell);
          if (cleaned === null || cleaned === undefined) continue;
          if (typeof cleaned === 'string' && trimStr(cleaned) === null) continue;

          const installDate = excelDate(cleaned);
          const key = obuDedupKey(vehicleNumber, vendor, installDate);
          if (seen.has(key)) continue;
          seen.add(key);

          // Preserve the raw cell text (e.g. "Yes", "Pending") as `status` so
          // the signal survives even when the cell isn't parseable as a date.
          const rawText = typeof cleaned === 'string' ? trimStr(cleaned) : null;

          const record: ObuInstallInsert = {
            vehicleId,
            vehicleNumber,
            vendor,
            installDate,
            installedBy: null,
            status: installDate ? null : rawText,
            remarks: null,
            sourceWorkbook: 'CCE Fleet Listing / OBU',
          };
          staged.push(record);
          pushSample(result, { sheet: sheetName, ...record });
        }

        if (!vehicleId) {
          // Not fatal — ObuInstall.vehicleId is nullable — but surface it so we
          // can track joinable coverage.
          result.errors.push({
            row: rowNum,
            msg: `[OBU] No Vehicle row for "${vehicleNumber}" (ObuInstall.vehicleId left null)`,
          });
        }
      }
    }
  }

  // -------------------------------------------------------- OBU Working sheet
  {
    const workingMatrix = readSheet(FILE, 'OBU Working');
    if (workingMatrix.length >= 2) {
      const workingRows = workingMatrix.length - 1;
      result.rowsSkipped += workingRows;
      result.errors.push({
        row: 0,
        msg: `[OBU Working] Skipped ${workingRows} rows — sheet is a staging duplicate of "OBU"`,
      });
    }
  }

  // ---------------------------------------------------------- Agent OBU sheet
  {
    const sheetName = 'Agent OBU';
    const matrix = readSheet(FILE, sheetName);
    if (matrix.length >= 2) {
      const header = (matrix[0] ?? []) as unknown[];
      const dataRows = matrix.slice(1);
      result.rowsRead += dataRows.length;

      const cVehicleNo = colIndex(header, 'VehicleNo');
      const cInstallDate = colIndex(header, 'Install Date');
      const cInstalledBy = colIndex(header, 'Installed By');
      const cStatus = colIndex(header, 'Status');
      const cRemarks = colIndex(header, 'Remarks');

      for (let i = 0; i < dataRows.length; i += 1) {
        const row = (dataRows[i] ?? []) as unknown[];
        const vehicleNumber = cVehicleNo >= 0 ? trimStr(row[cVehicleNo]) : null;
        if (!vehicleNumber) {
          result.rowsSkipped += 1;
          continue;
        }
        const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '') ?? null;
        const installDate =
          cInstallDate >= 0 ? excelDate(row[cInstallDate]) : null;
        const rawInstallCell =
          cInstallDate >= 0 ? nullIfError(row[cInstallDate]) : null;
        const statusFromCell =
          typeof rawInstallCell === 'string' ? trimStr(rawInstallCell) : null;

        const key = obuDedupKey(vehicleNumber, 'AGENT', installDate);
        if (seen.has(key)) continue;
        seen.add(key);

        const record: ObuInstallInsert = {
          vehicleId,
          vehicleNumber,
          vendor: 'AGENT',
          installDate,
          installedBy:
            cInstalledBy >= 0 ? trimStr(row[cInstalledBy]) ?? 'AGENT' : 'AGENT',
          status:
            cStatus >= 0 ? trimStr(row[cStatus]) : installDate ? null : statusFromCell,
          remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
          sourceWorkbook: 'CCE Fleet Listing / Agent OBU',
        };
        staged.push(record);
        pushSample(result, { sheet: sheetName, ...record });
      }
    }
  }

  result.rowsToWrite = staged.length;

  // TODO(prisma-draft): `ObuInstall` lives in `prisma/schema.draft.prisma` and
  // is not yet in the generated client. We guard the write with a runtime
  // capability check so the script stays green until the draft schema is
  // applied. Once `prisma generate` picks up the model, this branch will
  // start persisting rows automatically.
  if (!args.dryRun && staged.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = prisma as any;
    if (client.obuInstall?.createMany) {
      for (const batch of chunk(staged, WRITE_BATCH)) {
        try {
          await client.obuInstall.createMany({
            data: batch,
            skipDuplicates: true,
          });
        } catch (err) {
          result.errors.push({
            row: -1,
            msg: `ObuInstall batch failed: ${String(err)}`,
          });
        }
      }
    } else {
      result.errors.push({
        row: 0,
        msg: 'TODO(prisma-draft): ObuInstall model not yet in generated client',
      });
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Recall Campaign → RecallCampaign                                           */
/* -------------------------------------------------------------------------- */

async function importRecallCampaign(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'Recall Campaign';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cModel = colIndex(header, 'Model');
  const cRecallDate = colIndex(header, 'Recall Date');
  const cRecallDetails = colIndex(header, 'Recall Details');
  const cCce = colIndex(header, 'CCE');
  const cAppointmentBooked = colIndex(header, 'Appointment Booked');
  const cRemarks = colIndex(header, 'Remarks');

  type RecallInsert = {
    vehicleId: string;
    vehicleNumber: string;
    model: string | null;
    recallDate: string | null;
    recallDetails: string | null;
    cce: string | null;
    appointmentBooked: string | null;
    remarks: string | null;
  };

  const staged: RecallInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `[Recall] No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }
    const record: RecallInsert = {
      vehicleId,
      vehicleNumber,
      model: cModel >= 0 ? trimStr(row[cModel]) : null,
      recallDate: cRecallDate >= 0 ? trimStr(row[cRecallDate]) : null,
      recallDetails: cRecallDetails >= 0 ? trimStr(row[cRecallDetails]) : null,
      cce: cCce >= 0 ? trimStr(row[cCce]) : null,
      appointmentBooked: cAppointmentBooked >= 0 ? trimStr(row[cAppointmentBooked]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.recallCampaign.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `RecallCampaign batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Adbule → AdBlueUsage (model pending — schema.draft.prisma)                 */
/* -------------------------------------------------------------------------- */

async function importAdBlue(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'Adbule';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cTopUpDate = colIndex(header, 'Top Up Date');
  const cQuantityLitres = colIndex(header, 'Quantity (L)');
  const cMileage = colIndex(header, 'Mileage');
  const cRemarks = colIndex(header, 'Remarks');

  type AdBlueStaged = {
    vehicleId: string;
    vehicleNumber: string;
    topUpDate: Date | null;
    quantityLitres: number | null;
    mileage: number | null;
    remarks: string | null;
  };

  const staged: AdBlueStaged[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `[AdBlue] No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }

    const record: AdBlueStaged = {
      vehicleId,
      vehicleNumber,
      topUpDate: cTopUpDate >= 0 ? excelDate(row[cTopUpDate]) : null,
      quantityLitres: cQuantityLitres >= 0 ? parseDecimal(row[cQuantityLitres]) : null,
      mileage: cMileage >= 0 ? parseIntSafe(row[cMileage]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    // TODO(prisma-draft): call `prisma.adBlueUsage.createMany({ data: batch })`
    //   once `AdBlueUsage` is generated via `schema.draft.prisma`. For now we
    //   flag the dry-run bypass so callers can see the work wasn't committed.
    result.errors.push({
      row: -1,
      msg: 'AdBlueUsage model not yet generated; staged rows not written.',
    });
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Car Track → CarTrackRecord                                                 */
/* -------------------------------------------------------------------------- */

async function importCarTrack(args: Args): Promise<ImportResult> {
  const sheetName = 'Car Track';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cCompany = colIndex(header, 'Company');
  const cContractEnd = colIndex(header, 'Contract End');
  const cContractState = colIndex(header, 'Contract State');
  const cClientName = colIndex(header, 'Client Name');
  const cAnniversaryDate = colIndex(header, 'Anniversary Date');
  const cRemarks = colIndex(header, 'Remarks');

  type CarTrackInsert = {
    vehicleNumber: string;
    company: string | null;
    contractEnd: string | null;
    contractState: string | null;
    clientName: string | null;
    anniversaryDate: string | null;
    remarks: string | null;
  };

  const staged: CarTrackInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const record: CarTrackInsert = {
      vehicleNumber,
      company: cCompany >= 0 ? trimStr(row[cCompany]) : null,
      contractEnd: cContractEnd >= 0 ? trimStr(row[cContractEnd]) : null,
      contractState: cContractState >= 0 ? trimStr(row[cContractState]) : null,
      clientName: cClientName >= 0 ? trimStr(row[cClientName]) : null,
      anniversaryDate: cAnniversaryDate >= 0 ? trimStr(row[cAnniversaryDate]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.carTrackRecord.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `CarTrackRecord batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* AVP → AvpRecord                                                            */
/* -------------------------------------------------------------------------- */

async function importAvp(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'AVP';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cCustomer = colIndex(header, 'Customer');
  const cAvpDueDate = colIndex(header, 'AVP Due Date');
  const cDaysToDue = colIndex(header, 'Days To Due');
  const cVetaInstallDate = colIndex(header, 'VETA Install Date');
  const cCce = colIndex(header, 'CCE');
  const cAction = colIndex(header, 'Action');
  const cRemarks = colIndex(header, 'Remarks');

  type AvpInsert = {
    vehicleId: string;
    vehicleNumber: string;
    customer: string | null;
    avpDueDate: string | null;
    daysToDue: number | null;
    vetaInstallDate: string | null;
    cce: string | null;
    action: string | null;
    remarks: string | null;
  };

  const staged: AvpInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `[AVP] No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }
    const record: AvpInsert = {
      vehicleId,
      vehicleNumber,
      customer: cCustomer >= 0 ? trimStr(row[cCustomer]) : null,
      avpDueDate: cAvpDueDate >= 0 ? trimStr(row[cAvpDueDate]) : null,
      daysToDue: cDaysToDue >= 0 ? parseIntSafe(row[cDaysToDue]) : null,
      vetaInstallDate: cVetaInstallDate >= 0 ? trimStr(row[cVetaInstallDate]) : null,
      cce: cCce >= 0 ? trimStr(row[cCce]) : null,
      action: cAction >= 0 ? trimStr(row[cAction]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.avpRecord.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `AvpRecord batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Vehicle Key → VehicleKeyRecord (header starts at column B)                 */
/* -------------------------------------------------------------------------- */

async function importVehicleKey(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'Vehicle Key';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  // Header/data rows start at column B (index 1). Slice every row accordingly.
  const shift = 1;
  const header = ((matrix[0] ?? []) as unknown[]).slice(shift);
  const dataRows = matrix.slice(1).map((r) => (r ?? []).slice(shift));
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cRemoteKey = colIndex(header, 'Remote Key');
  const cManualKey = colIndex(header, 'Manual Key');
  const cDigitalKey = colIndex(header, 'Digital Key');
  const cPressRemote = colIndex(header, 'Press Remote');
  const cPressManual = colIndex(header, 'Press Manual');
  const cMissingKey = colIndex(header, 'Missing Key');
  const cRemarks = colIndex(header, 'Remarks');

  type KeyInsert = {
    vehicleId: string;
    vehicleNumber: string;
    remoteKey: string | null;
    manualKey: string | null;
    digitalKey: string | null;
    pressRemote: string | null;
    pressManual: string | null;
    missingKey: string | null;
    remarks: string | null;
  };

  const staged: KeyInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i] as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `[VehicleKey] No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }
    const record: KeyInsert = {
      vehicleId,
      vehicleNumber,
      remoteKey: cRemoteKey >= 0 ? trimStr(row[cRemoteKey]) : null,
      manualKey: cManualKey >= 0 ? trimStr(row[cManualKey]) : null,
      digitalKey: cDigitalKey >= 0 ? trimStr(row[cDigitalKey]) : null,
      pressRemote: cPressRemote >= 0 ? trimStr(row[cPressRemote]) : null,
      pressManual: cPressManual >= 0 ? trimStr(row[cPressManual]) : null,
      missingKey: cMissingKey >= 0 ? trimStr(row[cMissingKey]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.vehicleKeyRecord.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `VehicleKeyRecord batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* CCE Listing → CceAssignment                                                */
/* -------------------------------------------------------------------------- */

async function importCceListing(args: Args): Promise<ImportResult> {
  const sheetName = 'CCE Listing';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cSales = colIndex(header, 'Sales');
  const cCceCustomer = colIndex(header, 'CCE Customer');
  const cBackupCce = colIndex(header, 'Backup CCE');
  const cTowingVendor = colIndex(header, 'Towing Vendor');
  const cTowPhone = colIndex(header, 'Tow Phone');
  const cTransportCode = colIndex(header, 'Transport Code');
  const cConditions = colIndex(header, 'Conditions');
  const cCustomerName = colIndex(header, 'Customer Name');

  type CceInsert = {
    sales: string;
    cceCustomer: string | null;
    backupCce: string | null;
    towingVendor: string | null;
    towPhone: string | null;
    transportCode: string | null;
    conditions: string | null;
    customerName: string | null;
  };

  const staged: CceInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const sales = trimStr(row[cSales]);
    if (!sales) {
      result.rowsSkipped += 1;
      continue;
    }
    const record: CceInsert = {
      sales,
      cceCustomer: cCceCustomer >= 0 ? trimStr(row[cCceCustomer]) : null,
      backupCce: cBackupCce >= 0 ? trimStr(row[cBackupCce]) : null,
      towingVendor: cTowingVendor >= 0 ? trimStr(row[cTowingVendor]) : null,
      towPhone: cTowPhone >= 0 ? trimStr(row[cTowPhone]) : null,
      transportCode: cTransportCode >= 0 ? trimStr(row[cTransportCode]) : null,
      conditions: cConditions >= 0 ? trimStr(row[cConditions]) : null,
      customerName: cCustomerName >= 0 ? trimStr(row[cCustomerName]) : null,
    };
    staged.push(record);
    pushSample(result, record);
    // TODO(cce-listing): multi-line `conditions` cells may wrap across lines
    // inside a merged cell — verify post-import that no rows are truncated.
    void rowNum;
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.cceAssignment.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `CceAssignment batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* RA FMP → FmpRecord + VehicleServicing                                      */
/* -------------------------------------------------------------------------- */

async function importRaFmp(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'RA FMP';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cWorkshopFmp = colIndex(header, 'Workshop FMP');
  const cIntervalMonths = colIndex(header, 'Interval Months');
  const cIntervalKm = colIndex(header, 'Interval KM');
  const cNextServiceDate = colIndex(header, 'Next Service Date');
  const cCce = colIndex(header, 'CCE');
  const cCannotMiss = colIndex(header, 'Cannot Miss');
  const cRemarks = colIndex(header, 'Remarks');

  type FmpInsert = {
    vehicleId: string;
    vehicleNumber: string;
    workshopFmp: string | null;
    intervalMonths: number | null;
    intervalKm: number | null;
    nextServiceDate: string | null;
    cce: string | null;
    cannotMiss: string | null;
    remarks: string | null;
  };

  const staged: FmpInsert[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({ row: rowNum, msg: `[RA FMP] No Vehicle for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }
    const record: FmpInsert = {
      vehicleId,
      vehicleNumber,
      workshopFmp: cWorkshopFmp >= 0 ? trimStr(row[cWorkshopFmp]) : null,
      intervalMonths: cIntervalMonths >= 0 ? parseIntSafe(row[cIntervalMonths]) : null,
      intervalKm: cIntervalKm >= 0 ? parseIntSafe(row[cIntervalKm]) : null,
      nextServiceDate: cNextServiceDate >= 0 ? trimStr(row[cNextServiceDate]) : null,
      cce: cCce >= 0 ? trimStr(row[cCce]) : null,
      cannotMiss: cCannotMiss >= 0 ? trimStr(row[cCannotMiss]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.fmpRecord.createMany({ data: batch });
      } catch (err) {
        result.errors.push({ row: -1, msg: `FmpRecord batch failed: ${String(err)}` });
      }
    }

    // TODO(ra-fmp): derive a `VehicleServicing` row per record from
    //   `nextServiceDate` + `intervalMonths` so the servicing dashboard can
    //   consume RA-provided cadence without a second import. Requires mapping
    //   the string date to a real `DateTime` value first.
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Spare parts balance → SparePartHold (pending schema.draft.prisma)          */
/* -------------------------------------------------------------------------- */

async function importSpareParts(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'Spare parts balance';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cPartNo = colIndex(header, 'Part No');
  const cPartDesc = colIndex(header, 'Part Description');
  const cQuantity = colIndex(header, 'Quantity');
  const cHoldSince = colIndex(header, 'Hold Since');
  const cRemarks = colIndex(header, 'Remarks');

  type SparePartStaged = {
    vehicleId: string | null;
    vehicleNumber: string;
    partNo: string | null;
    partDescription: string | null;
    quantity: number | null;
    holdSince: Date | null;
    remarks: string | null;
  };

  const staged: SparePartStaged[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '') ?? null;
    const record: SparePartStaged = {
      vehicleId,
      vehicleNumber,
      partNo: cPartNo >= 0 ? trimStr(row[cPartNo]) : null,
      partDescription: cPartDesc >= 0 ? trimStr(row[cPartDesc]) : null,
      quantity: cQuantity >= 0 ? parseIntSafe(row[cQuantity]) : null,
      holdSince: cHoldSince >= 0 ? excelDate(row[cHoldSince]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    // TODO(prisma-draft): call `prisma.sparePartHold.createMany({ data: batch })`
    //   once the `SparePartHold` model is generated via `schema.draft.prisma`.
    result.errors.push({
      row: -1,
      msg: 'SparePartHold model not yet generated; staged rows not written.',
    });
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Servicing Cannot miss → ServicingCannotMissRule (pending)                  */
/* -------------------------------------------------------------------------- */

async function importServicingCannotMiss(args: Args): Promise<ImportResult> {
  const sheetName = 'Servicing Cannot miss';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cCustomer = colIndex(header, 'Customer');
  const cModel = colIndex(header, 'Model');
  const cRuleType = colIndex(header, 'Rule Type');
  const cDetails = colIndex(header, 'Details');
  const cRemarks = colIndex(header, 'Remarks');

  type RuleStaged = {
    customer: string | null;
    model: string | null;
    ruleType: string | null;
    details: string | null;
    remarks: string | null;
  };

  const staged: RuleStaged[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const customer = cCustomer >= 0 ? trimStr(row[cCustomer]) : null;
    const model = cModel >= 0 ? trimStr(row[cModel]) : null;
    if (!customer && !model) {
      result.rowsSkipped += 1;
      continue;
    }
    const record: RuleStaged = {
      customer,
      model,
      ruleType: cRuleType >= 0 ? trimStr(row[cRuleType]) : null,
      details: cDetails >= 0 ? trimStr(row[cDetails]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    // TODO(prisma-draft): call `prisma.servicingCannotMissRule.createMany(...)`
    //   once the draft schema is applied.
    result.errors.push({
      row: -1,
      msg: 'ServicingCannotMissRule model not yet generated; staged rows not written.',
    });
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Opel Corsa WMirror → VehicleCampaign (pending)                             */
/* -------------------------------------------------------------------------- */

async function importOpelCorsaCampaign(
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const sheetName = 'Opel Corsa WMirror';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const cVehicleNo = colIndex(header, 'VehicleNo');
  const cStatus = colIndex(header, 'Status');
  const cAppointment = colIndex(header, 'Appointment');
  const cRemarks = colIndex(header, 'Remarks');

  type CampaignStaged = {
    vehicleId: string;
    vehicleNumber: string;
    campaignCode: 'OPEL_CORSA_WMIRROR';
    status: string | null;
    appointment: string | null;
    remarks: string | null;
  };

  const staged: CampaignStaged[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;
    const vehicleNumber = trimStr(row[cVehicleNo]);
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    const vehicleId = vehicleMap.get(keyVehicle(vehicleNumber) ?? '');
    if (!vehicleId) {
      result.errors.push({
        row: rowNum,
        msg: `[OpelCorsa] No Vehicle for ${vehicleNumber}`,
      });
      result.rowsSkipped += 1;
      continue;
    }
    const record: CampaignStaged = {
      vehicleId,
      vehicleNumber,
      campaignCode: 'OPEL_CORSA_WMIRROR',
      status: cStatus >= 0 ? trimStr(row[cStatus]) : null,
      appointment: cAppointment >= 0 ? trimStr(row[cAppointment]) : null,
      remarks: cRemarks >= 0 ? trimStr(row[cRemarks]) : null,
    };
    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    // TODO(prisma-draft): call `prisma.vehicleCampaign.createMany({ data: batch })`
    //   once `VehicleCampaign` is generated via `schema.draft.prisma`.
    result.errors.push({
      row: -1,
      msg: 'VehicleCampaign model not yet generated; staged rows not written.',
    });
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

async function main(): Promise<void> {
  const dryRun = !process.argv.includes('--commit');
  console.log(`[fleet-listing] dryRun=${dryRun}`);

  const results: ImportResult[] = [];

  // Fleet Listing must run first so newly-created vehicles are visible to the
  // sub-sheet handlers that need FK resolution.
  results.push(...(await importFleetListing({ dryRun })));

  const vehicleMap = await loadVehicleIdMap();
  console.log(`[fleet-listing] vehicleMap=${vehicleMap.size} entries`);

  results.push(await importLtaInspection({ dryRun }, vehicleMap));
  results.push(await importAccidentCases({ dryRun }, vehicleMap));
  results.push(await importVep({ dryRun }, vehicleMap));
  results.push(await importObu({ dryRun }, vehicleMap));
  results.push(await importObuInstalls({ dryRun }, vehicleMap));
  results.push(await importRecallCampaign({ dryRun }, vehicleMap));
  results.push(await importAdBlue({ dryRun }, vehicleMap));
  results.push(await importCarTrack({ dryRun }));
  results.push(await importAvp({ dryRun }, vehicleMap));
  results.push(await importVehicleKey({ dryRun }, vehicleMap));
  results.push(await importCceListing({ dryRun }));
  results.push(await importRaFmp({ dryRun }, vehicleMap));
  results.push(await importSpareParts({ dryRun }, vehicleMap));
  results.push(await importServicingCannotMiss({ dryRun }));
  results.push(await importOpelCorsaCampaign({ dryRun }, vehicleMap));

  printReport(results);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
