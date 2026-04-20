/**
 * Import the Replacement Pool vehicle availability list into `fc_replacement_pool`.
 *
 * Source workbook: `docs/Google Sheets/Replacement Pool Vehicle Availability List.xlsx`
 *
 * Sheets handled:
 *   - "Replacement Pool"     → active pool rows (headers on row 3, 0-indexed → row 2)
 *   - "Closed Rental List"   → historical rows, written with status = 'CLOSED'
 *   - "Parking Location"     → consolidated parking ledger → fc_parking_assignments
 *
 * Prisma vs raw SQL:
 *   The current Prisma schema (see `prisma/schema.prisma`) does NOT declare a
 *   `ReplacementPool` model, and no `schema.draft.prisma` exists in this repo.
 *   The `/replacements` UI (`src/app/(dashboard)/replacements/page.tsx`) queries
 *   the raw SQL Server table `fc_replacement_pool` directly via `@/lib/db`.
 *   We therefore fall through to `prisma.$executeRaw` against that table, but
 *   the code is written so that swapping to `prisma.replacementPool.upsert`
 *   requires only replacing the `writeRow` helper when the model is added.
 *
 *   A `ParkingAssignment` model has been drafted in `prisma/schema.draft.prisma`
 *   but may not yet exist in the generated Prisma client. The parking handler
 *   therefore guards the write path — see `importParkingLocation` below.
 *
 * Usage:
 *   pnpm tsx scripts/import/import-replacement-pool.ts            # dry run
 *   pnpm tsx scripts/import/import-replacement-pool.ts --commit   # write
 */

import { PrismaClient, Prisma } from '@prisma/client';
import {
  readSheet,
  excelDate,
  trimStr,
  parseIntSafe,
  parseBool,
  colIndex,
  printReport,
  type ImportResult,
} from './lib/excel-utils';

const FILE = 'docs/Google Sheets/Replacement Pool Vehicle Availability List.xlsx';

/** First plate-like token in a Remarks blob — used when Replacement For is NULL. */
const VEHICLE_PLATE_RE = /\b([A-Z]{2,3}[0-9]{3,4}[A-Z]?)\b/;

const prisma = new PrismaClient();

/** Snake-case DB columns that `fc_replacement_pool` owns. */
type RowPayload = Readonly<{
  vehicle: string;
  obu_unit: string | null;
  make_model: string | null;
  colour: string | null;
  ord: Date | null;
  ownership: string | null;
  mileage: number | null;
  location: string | null;
  car_park_location: string | null;
  car_park_driver: string | null;
  in_car_camera: boolean | null;
  vep_install: string | null;
  status: string | null;
  allocation: string | null;
  date_out: Date | null;
  date_ready_to_return: Date | null;
  replacement_reason: string | null;
  le: string | null;
  customer: string | null;
  reservation_date: Date | null;
  test_drive_date: Date | null;
  roll_out_date: Date | null;
  rental_period_st: string | null;
  rental_period_lt: string | null;
  new_remarks: string | null;
  remarks: string | null;
  replacement_for: string | null;
}>;

/**
 * Map spreadsheet header labels → payload keys. Header lookup is case- and
 * whitespace-insensitive thanks to {@link colIndex}.
 */
const COLUMN_MAP: ReadonlyArray<readonly [header: string, key: keyof RowPayload]> = [
  ['Vehicle', 'vehicle'],
  ['OBU Unit', 'obu_unit'],
  ['Make & Model', 'make_model'],
  ['Colour', 'colour'],
  ['ORD', 'ord'],
  ['Ownership', 'ownership'],
  ['Mileage', 'mileage'],
  ['Location', 'location'],
  ['Car Park Location', 'car_park_location'],
  ['Car Park Location (Driver)', 'car_park_driver'],
  ['In-Car Camera', 'in_car_camera'],
  ['VEP Install', 'vep_install'],
  ['Status', 'status'],
  ['Allocation', 'allocation'],
  ['Date Out', 'date_out'],
  ['Date Ready to Return', 'date_ready_to_return'],
  ['Replacement (Accident/Servicing)', 'replacement_reason'],
  ['LE', 'le'],
  ['Customer', 'customer'],
  ['Reservation Date', 'reservation_date'],
  ['Test Drive Date/Time', 'test_drive_date'],
  ['Roll-out Date', 'roll_out_date'],
  ['Rental Period (ST)', 'rental_period_st'],
  ['Rental Period (LT)', 'rental_period_lt'],
  ['New Remarks', 'new_remarks'],
  ['Remarks', 'remarks'],
  ['Replacement For', 'replacement_for'],
];

/** Column keys that should be parsed as Excel serial dates. */
const DATE_KEYS = new Set<keyof RowPayload>([
  'ord',
  'date_out',
  'date_ready_to_return',
  'reservation_date',
  'test_drive_date',
  'roll_out_date',
]);

/**
 * Resolve header indices once per sheet so row parsing stays O(cols).
 * Missing headers resolve to `-1` and downstream lookups produce `null`.
 */
function resolveIndices(
  header: unknown[],
): ReadonlyMap<keyof RowPayload, number> {
  const out = new Map<keyof RowPayload, number>();
  for (const [label, key] of COLUMN_MAP) {
    out.set(key, colIndex(header, label));
  }
  return out;
}

function cellAt(row: unknown[], idx: number): unknown {
  if (idx < 0 || idx >= row.length) return null;
  return row[idx];
}

/**
 * Build a row payload from a raw Excel row. Returns `null` when the row has
 * no vehicle plate — those are summary / blank rows we must skip.
 */
function buildRow(
  row: unknown[],
  indices: ReadonlyMap<keyof RowPayload, number>,
  overrides: Partial<RowPayload> = {},
): RowPayload | null {
  const vehicle = trimStr(cellAt(row, indices.get('vehicle') ?? -1));
  if (!vehicle) return null;

  // Start with nulls so every key in RowPayload is present.
  const draft: Record<string, unknown> = {
    vehicle,
    obu_unit: null,
    make_model: null,
    colour: null,
    ord: null,
    ownership: null,
    mileage: null,
    location: null,
    car_park_location: null,
    car_park_driver: null,
    in_car_camera: null,
    vep_install: null,
    status: null,
    allocation: null,
    date_out: null,
    date_ready_to_return: null,
    replacement_reason: null,
    le: null,
    customer: null,
    reservation_date: null,
    test_drive_date: null,
    roll_out_date: null,
    rental_period_st: null,
    rental_period_lt: null,
    new_remarks: null,
    remarks: null,
    replacement_for: null,
  };

  for (const [, key] of COLUMN_MAP) {
    if (key === 'vehicle') continue;
    const idx = indices.get(key) ?? -1;
    const raw = cellAt(row, idx);

    if (key === 'mileage') {
      draft[key] = parseIntSafe(raw);
      continue;
    }
    if (key === 'in_car_camera') {
      draft[key] = parseBool(raw);
      continue;
    }
    if (DATE_KEYS.has(key)) {
      draft[key] = excelDate(raw);
      continue;
    }
    draft[key] = trimStr(raw);
  }

  // Fallback: derive `replacement_for` from the first plate token in Remarks.
  // Customer extraction from Remarks is non-trivial (free-form narrative
  // mixing contact names, drivers, and companies) — leave as TODO so the
  // source-of-truth customer arrives via a downstream join, not a regex.
  if (!draft.replacement_for) {
    const remarks = typeof draft.remarks === 'string' ? draft.remarks : '';
    const match = VEHICLE_PLATE_RE.exec(remarks.toUpperCase());
    if (match) draft.replacement_for = match[1];
  }
  // TODO(customer-from-remarks): the Customer column is ~100% blank per audit.
  // Leave remarks untouched; customer resolution belongs to a follow-up pass
  // that joins against `fc_detailing_jobs` / master customer data.

  return { ...(draft as RowPayload), ...overrides };
}

/**
 * Persist a single row. When Prisma exposes a `replacementPool` model in the
 * future this helper is the single seam to swap in `prisma.replacementPool.upsert`.
 */
async function writeRow(row: RowPayload): Promise<void> {
  // Natural key on this table is `vehicle`. MERGE provides an upsert with a
  // server-generated `id` default (NEWID()) on the insert branch.
  await prisma.$executeRaw(Prisma.sql`
    MERGE fc_replacement_pool AS target
    USING (SELECT ${row.vehicle} AS vehicle) AS src
      ON target.vehicle = src.vehicle
    WHEN MATCHED THEN UPDATE SET
      obu_unit             = ${row.obu_unit},
      make_model           = ${row.make_model},
      colour               = ${row.colour},
      ord                  = ${row.ord},
      ownership            = ${row.ownership},
      mileage              = ${row.mileage},
      location             = ${row.location},
      car_park_location    = ${row.car_park_location},
      car_park_driver      = ${row.car_park_driver},
      in_car_camera        = ${row.in_car_camera},
      vep_install          = ${row.vep_install},
      status               = ${row.status},
      allocation           = ${row.allocation},
      date_out             = ${row.date_out},
      date_ready_to_return = ${row.date_ready_to_return},
      replacement_reason   = ${row.replacement_reason},
      le                   = ${row.le},
      customer             = ${row.customer},
      reservation_date     = ${row.reservation_date},
      test_drive_date      = ${row.test_drive_date},
      roll_out_date        = ${row.roll_out_date},
      rental_period_st     = ${row.rental_period_st},
      rental_period_lt     = ${row.rental_period_lt},
      new_remarks          = ${row.new_remarks},
      remarks              = ${row.remarks},
      replacement_for      = ${row.replacement_for},
      updated_at           = GETDATE()
    WHEN NOT MATCHED THEN INSERT (
      vehicle, obu_unit, make_model, colour, ord, ownership, mileage, location,
      car_park_location, car_park_driver, in_car_camera, vep_install, status,
      allocation, date_out, date_ready_to_return, replacement_reason, le,
      customer, reservation_date, test_drive_date, roll_out_date,
      rental_period_st, rental_period_lt, new_remarks, remarks, replacement_for
    ) VALUES (
      ${row.vehicle}, ${row.obu_unit}, ${row.make_model}, ${row.colour},
      ${row.ord}, ${row.ownership}, ${row.mileage}, ${row.location},
      ${row.car_park_location}, ${row.car_park_driver}, ${row.in_car_camera},
      ${row.vep_install}, ${row.status}, ${row.allocation}, ${row.date_out},
      ${row.date_ready_to_return}, ${row.replacement_reason}, ${row.le},
      ${row.customer}, ${row.reservation_date}, ${row.test_drive_date},
      ${row.roll_out_date}, ${row.rental_period_st}, ${row.rental_period_lt},
      ${row.new_remarks}, ${row.remarks}, ${row.replacement_for}
    );
  `);
}

interface SheetOptions {
  sheet: string;
  /** Zero-based index of the row carrying header labels. */
  headerRowIdx: number;
  /** Optional per-row overrides applied after normal field extraction. */
  overrides?: Partial<RowPayload>;
}

/** Shared reader for both active and closed-rental sheets. */
async function importSheet(
  opts: SheetOptions,
  dryRun: boolean,
): Promise<ImportResult> {
  const result: ImportResult = {
    sheet: opts.sheet,
    rowsRead: 0,
    rowsSkipped: 0,
    rowsToWrite: 0,
    errors: [],
    samples: [],
  };

  const rows = readSheet(FILE, opts.sheet);
  if (rows.length <= opts.headerRowIdx) {
    result.errors.push({
      row: 0,
      msg: `sheet "${opts.sheet}" has no rows at headerRowIdx=${opts.headerRowIdx}`,
    });
    return result;
  }

  const header = rows[opts.headerRowIdx];
  if (!Array.isArray(header)) {
    result.errors.push({ row: opts.headerRowIdx + 1, msg: 'header row not an array' });
    return result;
  }

  const indices = resolveIndices(header);
  if ((indices.get('vehicle') ?? -1) < 0) {
    result.errors.push({ row: opts.headerRowIdx + 1, msg: 'missing "Vehicle" column' });
    return result;
  }

  for (let r = opts.headerRowIdx + 1; r < rows.length; r++) {
    const excelRow = r + 1; // 1-based for humans
    const raw = rows[r];
    if (!Array.isArray(raw)) {
      result.rowsSkipped++;
      continue;
    }
    result.rowsRead++;

    let payload: RowPayload | null;
    try {
      payload = buildRow(raw, indices, opts.overrides ?? {});
    } catch (err) {
      result.errors.push({ row: excelRow, msg: `buildRow: ${String(err)}` });
      continue;
    }

    if (!payload) {
      result.rowsSkipped++;
      continue;
    }

    result.rowsToWrite++;
    if (result.samples.length < 3) result.samples.push(payload);

    if (!dryRun) {
      try {
        await writeRow(payload);
      } catch (err) {
        result.errors.push({
          row: excelRow,
          msg: `write ${payload.vehicle}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  return result;
}

async function importMainPool(dryRun: boolean): Promise<ImportResult> {
  // Headers on sheet row 3 (rows 0-2 are summary stats) → zero-based index 2.
  return importSheet({ sheet: 'Replacement Pool', headerRowIdx: 2 }, dryRun);
}

async function importClosedRental(dryRun: boolean): Promise<ImportResult> {
  // Closed Rental List is historical — force status so UI filters can exclude.
  // Header row assumed at index 2 to match the main sheet; adjust if the
  // workbook structure diverges.
  return importSheet(
    {
      sheet: 'Closed Rental List',
      headerRowIdx: 2,
      overrides: { status: 'CLOSED' },
    },
    dryRun,
  );
}

/* -------------------------------------------------------------------------- */
/* Parking Location                                                           */
/* -------------------------------------------------------------------------- */

/** Snake-cased payload for `fc_parking_assignments` / `ParkingAssignment`. */
interface ParkingPayload {
  vehicleNumber: string;
  zone: string | null;
  lotNumber: string | null;
  lotType: string | null;
  assignedAt: Date | null;
  releasedAt: Date | null;
  driverSubmitted: boolean | null;
  remarks: string | null;
  sourceWorkbook: string;
}

/** Expected header labels on the "Parking Location" sheet (case-insensitive). */
const PARKING_VEHICLE_HEADERS: readonly string[] = ['Vehicle No', 'Vehicle'];
const PARKING_ZONE_HEADERS: readonly string[] = ['Zone', 'Location', 'Carpark'];
const PARKING_LOT_HEADERS: readonly string[] = ['Lot No', 'Lot Number'];
const PARKING_LOT_TYPE_HEADERS: readonly string[] = ['Lot Type', 'Status'];
const PARKING_ASSIGNED_HEADERS: readonly string[] = ['Assigned Date', 'Parked At', 'Assigned At'];
const PARKING_RELEASED_HEADERS: readonly string[] = ['Released At', 'Out Date', 'Released Date'];
const PARKING_DRIVER_HEADERS: readonly string[] = ['Driver Submitted'];
const PARKING_REMARKS_HEADERS: readonly string[] = ['Remarks'];

/** First matching column index for any of `candidates`, or `-1`. */
function firstColIndex(header: unknown[], candidates: readonly string[]): number {
  for (const c of candidates) {
    const i = colIndex(header, c);
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * Build a ParkingPayload from a raw sheet row.
 *
 * Skips rows where the vehicle number is blank or an Excel error sentinel — the
 * "Parking Location" tab contains a long tail of `#N/A` VLOOKUP misses.
 */
function buildParkingRow(
  row: unknown[],
  idx: Readonly<{
    vehicle: number;
    zone: number;
    lotNumber: number;
    lotType: number;
    assignedAt: number;
    releasedAt: number;
    driverSubmitted: number;
    remarks: number;
  }>,
): ParkingPayload | null {
  const vehicleNumber = trimStr(cellAt(row, idx.vehicle));
  if (!vehicleNumber) return null;

  // trimStr already coerces #N/A / #REF! to null — double-check to be explicit.
  const upper = vehicleNumber.toUpperCase();
  if (upper === '#N/A' || upper === '#REF!') return null;

  return {
    vehicleNumber,
    zone: trimStr(cellAt(row, idx.zone)),
    lotNumber: trimStr(cellAt(row, idx.lotNumber)),
    lotType: trimStr(cellAt(row, idx.lotType)),
    assignedAt: excelDate(cellAt(row, idx.assignedAt)),
    releasedAt: excelDate(cellAt(row, idx.releasedAt)),
    driverSubmitted: parseBool(cellAt(row, idx.driverSubmitted)),
    remarks: trimStr(cellAt(row, idx.remarks)),
    sourceWorkbook: 'Replacement Pool / Parking Location',
  };
}

/**
 * Import the "Parking Location" sheet into `fc_parking_assignments`.
 *
 * The sheet is a cached IMPORTRANGE + VLOOKUP consolidator: roughly 1,442 rows
 * × 16 columns (2 of which are trailing pivot-table helpers we ignore). The
 * canonical columns are `Vehicle`, `Location` (→ zone), and `Status`
 * (→ lotType). Assigned/released timestamps, lot number, driver-submitted and
 * remarks are not carried in this tab but are retained in the handler so that
 * future workbook revisions can populate them without a code change.
 */
async function importParkingLocation(dryRun: boolean): Promise<ImportResult> {
  const sheet = 'Parking Location';
  const result: ImportResult = {
    sheet,
    rowsRead: 0,
    rowsSkipped: 0,
    rowsToWrite: 0,
    errors: [],
    samples: [],
  };

  const rows = readSheet(FILE, sheet);
  if (rows.length === 0) {
    result.errors.push({ row: 0, msg: `sheet "${sheet}" is empty or missing` });
    return result;
  }

  const header = rows[0];
  if (!Array.isArray(header)) {
    result.errors.push({ row: 1, msg: 'header row not an array' });
    return result;
  }

  const idx = {
    vehicle: firstColIndex(header, PARKING_VEHICLE_HEADERS),
    zone: firstColIndex(header, PARKING_ZONE_HEADERS),
    lotNumber: firstColIndex(header, PARKING_LOT_HEADERS),
    lotType: firstColIndex(header, PARKING_LOT_TYPE_HEADERS),
    assignedAt: firstColIndex(header, PARKING_ASSIGNED_HEADERS),
    releasedAt: firstColIndex(header, PARKING_RELEASED_HEADERS),
    driverSubmitted: firstColIndex(header, PARKING_DRIVER_HEADERS),
    remarks: firstColIndex(header, PARKING_REMARKS_HEADERS),
  } as const;

  if (idx.vehicle < 0) {
    result.errors.push({ row: 1, msg: `missing vehicle-number column (looked for ${PARKING_VEHICLE_HEADERS.join(', ')})` });
    return result;
  }

  const batch: ParkingPayload[] = [];
  // Dedupe within the file as well — the unique key is (vehicleNumber, assignedAt)
  // and this sheet has no assignedAt, so duplicates collapse to one row per vehicle.
  const seen = new Set<string>();

  for (let r = 1; r < rows.length; r++) {
    const excelRow = r + 1;
    const raw = rows[r];
    if (!Array.isArray(raw)) {
      result.rowsSkipped++;
      continue;
    }
    result.rowsRead++;

    let payload: ParkingPayload | null;
    try {
      payload = buildParkingRow(raw, idx);
    } catch (err) {
      result.errors.push({ row: excelRow, msg: `buildParkingRow: ${String(err)}` });
      continue;
    }

    if (!payload) {
      result.rowsSkipped++;
      continue;
    }

    const dedupeKey = `${payload.vehicleNumber}|${
      payload.assignedAt ? payload.assignedAt.toISOString() : ''
    }`;
    if (seen.has(dedupeKey)) {
      result.rowsSkipped++;
      continue;
    }
    seen.add(dedupeKey);

    result.rowsToWrite++;
    if (result.samples.length < 3) result.samples.push(payload);
    batch.push(payload);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = prisma as any;
  if (!dryRun && batch.length > 0) {
    if (client.parkingAssignment?.createMany) {
      try {
        await client.parkingAssignment.createMany({ data: batch, skipDuplicates: true });
      } catch (err) {
        result.errors.push({
          row: 0,
          msg: `parkingAssignment.createMany: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    } else {
      result.errors.push({
        row: 0,
        msg: 'TODO(prisma-draft): ParkingAssignment model not yet in generated client',
      });
    }
  }

  return result;
}

async function main(): Promise<void> {
  const dryRun = !process.argv.includes('--commit');
  if (dryRun) {
    process.stdout.write('[import] DRY RUN — pass --commit to write\n');
  }

  const results: ImportResult[] = [
    await importMainPool(dryRun),
    await importClosedRental(dryRun),
    await importParkingLocation(dryRun),
  ];

  printReport(results);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await prisma.$disconnect();
  } catch {
    /* already disconnected */
  }
  process.exit(1);
});
