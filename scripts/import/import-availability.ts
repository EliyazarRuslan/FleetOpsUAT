/**
 * Import the `Availability As Of 2024.xlsx` master fleet availability workbook.
 *
 * Source workbook: `docs/Google Sheets/Availability As Of 2024.xlsx`
 *
 * Sheet plan (17 tabs total):
 *   Importers:
 *     - `Vehicle`                        → upsert into `Vehicle` (master registry)
 *     - `Agreement`                      → insert into NEW `RentalAgreement` model
 *     - `Available  ST  TD  Workshop`    → `VehicleStatus` (fleetBucket per sub-section in col A)
 *     - `LOUST`                          → `VehicleStatus` (fleetBucket=LOUST)
 *     - `Flexar`                         → `VehicleStatus` (fleetBucket=FLEXAR)
 *     - `Long Term ` (trailing space!)   → `VehicleStatus` (fleetBucket=LONG_TERM)
 *     - `MTM`                            → `VehicleStatus` (fleetBucket=MTM)
 *     - `Staff`                          → `VehicleStatus` (fleetBucket=STAFF)
 *     - `Limo`                           → `VehicleStatus` (fleetBucket=LIMO)
 *     - `Horizon`                        → `VehicleStatus` (fleetBucket=HORIZON)
 *     - `Daily Standby for Breakdown`    → `VehicleStatus` (fleetBucket=DAILY_STANDBY)
 *   Seed only (no DB insert):
 *     - `Legend`                         → `docs/legend-ref.json`
 *     - `Status`                         → enum reference, logged only
 *   Skip entirely:
 *     - `Write to Maximo`                (PowerApps staging artifact)
 *     - `Extracted and Sorted Data`      (scratchpad)
 *     - `old LT`                         (2017-18 snapshot)
 *     - `Report`                         (empty)
 *
 * Usage:
 *   npx tsx scripts/import/import-availability.ts            # dry run
 *   npx tsx scripts/import/import-availability.ts --commit   # write
 *
 * Design notes:
 * - All Prisma writes are guarded by `if (!args.dryRun)` — dry-run produces a
 *   full import report without touching the database.
 * - `RentalAgreement` and several new `Vehicle` columns (`chassisNo`,
 *   `coePrice`, etc.) live only in `prisma/schema.draft.prisma` today. Writes
 *   that depend on those fields are guarded with `TODO(prisma-draft)` comments
 *   and cast through `Prisma` / `unknown` so the file still compiles under the
 *   current generated client.
 * - Vehicle master sheet may contain duplicate `Vehicle No.` entries — we
 *   upsert with last-write-wins semantics, matching the spec.
 * - Fleet bucket sheets must join to `Vehicle.id` via `vehicleNumber`; rows
 *   that cannot be resolved are recorded in `result.errors` and skipped.
 * - `Daily Standby for Breakdown` in this workbook overlaps with the same-named
 *   tab in the Replacement Pool workbook. This importer owns the 2024 file —
 *   the Replacement Pool importer must skip that tab to avoid double-writes
 *   (see TODO in import-replacement-pool.ts).
 */

import { PrismaClient, Prisma } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

import {
  readSheet,
  excelDate,
  trimStr,
  parseIntSafe,
  parseDecimal,
  colIndex,
  printReport,
  chunk,
  type ImportResult,
} from './lib/excel-utils';
// `deduplicateCustomers` is imported for parity with the spec. The Availability
// workbook's customer strings come from source-of-truth Agreement + Vehicle
// sheets that are already normalized upstream, but the helper stays available
// for any ad-hoc dedup the caller may want to apply to `VehicleStatus.notes`
// downstream.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { deduplicateCustomers } from './lib/customer-dedup';

const FILE = 'docs/Google Sheets/Availability As Of 2024.xlsx';
const LEGEND_OUTPUT = 'docs/legend-ref.json';

const prisma = new PrismaClient();

/** Batch size for Prisma `createMany` / transactional inserts. */
const WRITE_BATCH = 100;

/** Number of parsed rows retained per sheet for dry-run verification. */
const SAMPLE_LIMIT = 5;

/** CLI flags parsed in {@link main}. */
interface Args {
  readonly dryRun: boolean;
}

/** Map of uppercased `vehicleNumber` → `Vehicle.id`, built once per run. */
type VehicleIdMap = ReadonlyMap<string, string>;

/* -------------------------------------------------------------------------- */
/* Fleet bucket sheet catalog                                                 */
/* -------------------------------------------------------------------------- */

interface FleetBucketSheet {
  readonly sheetName: string;
  readonly bucket: string;
  /** Zero-based row index carrying column headers. Defaults to 0. */
  readonly headerRowIdx?: number;
}

/**
 * Catalog of fleet-bucket sheets. Sheet names are preserved *verbatim* so the
 * trailing space on `Long Term ` and the double space on
 * `Available  ST  TD  Workshop` survive exactly as they appear in the file.
 */
const FLEET_BUCKET_SHEETS: readonly FleetBucketSheet[] = [
  { sheetName: 'Available  ST  TD  Workshop', bucket: 'MIXED' }, // sub-section from col A
  { sheetName: 'LOUST', bucket: 'LOUST' },
  { sheetName: 'Flexar', bucket: 'FLEXAR' },
  { sheetName: 'Long Term ', bucket: 'LONG_TERM' },
  { sheetName: 'MTM', bucket: 'MTM' },
  { sheetName: 'Staff', bucket: 'STAFF' },
  { sheetName: 'Limo', bucket: 'LIMO' },
  { sheetName: 'Horizon', bucket: 'HORIZON' },
  { sheetName: 'Daily Standby for Breakdown', bucket: 'DAILY_STANDBY' },
];

/* -------------------------------------------------------------------------- */
/* Shared helpers                                                             */
/* -------------------------------------------------------------------------- */

function emptyResult(sheet: string): ImportResult {
  return { sheet, rowsRead: 0, rowsSkipped: 0, rowsToWrite: 0, errors: [], samples: [] };
}

function pushSample(result: ImportResult, sample: unknown): void {
  if (result.samples.length < SAMPLE_LIMIT) result.samples.push(sample);
}

/** Normalize a vehicle number for joins (uppercase, collapsed whitespace). */
function keyVehicle(v: unknown): string | null {
  const s = trimStr(v);
  return s ? s.toUpperCase() : null;
}

function cellAt(row: unknown[], idx: number): unknown {
  if (idx < 0 || idx >= row.length) return null;
  return row[idx];
}

/**
 * Build a `vehicleNumber → id` lookup map from the current DB snapshot. Called
 * after `importVehicleMaster` so any newly-upserted vehicles are visible to
 * the downstream bucket importers.
 */
async function loadVehicleIdMap(): Promise<VehicleIdMap> {
  const rows = await prisma.vehicle.findMany({
    select: { id: true, vehicleNumber: true },
  });
  const map = new Map<string, string>();
  for (const r of rows) {
    const k = keyVehicle(r.vehicleNumber);
    if (k) map.set(k, r.id);
  }
  return map;
}

/* -------------------------------------------------------------------------- */
/* Vehicle master → Vehicle (upsert)                                          */
/* -------------------------------------------------------------------------- */

/**
 * Master `Vehicle` sheet parsed row. Matches both the current generated
 * `@prisma/client` fields (vehicleNumber, model, customerName) AND the fields
 * that `schema.draft.prisma` adds (chassisNo, engineNo, coeExpiryDate, etc.).
 * Draft-only fields are persisted via a cast when `prisma generate` has been
 * re-run against the draft schema — see {@link writeVehicleMasterRow}.
 */
interface VehicleMasterRow {
  readonly vehicleNumber: string;
  readonly model: string;
  readonly customerName: string | null;
  readonly insurerName: string | null;
  readonly chassisNo: string | null;
  readonly engineNo: string | null;
  readonly product: string | null;
  readonly stockListYn: string | null;
  readonly spareUnit: string | null;
  readonly obuUnit: string | null;
  readonly iuNumber: string | null;
  readonly coeExpiryDate: Date | null;
  readonly coePrice: number | null;
  readonly buyDate: Date | null;
  readonly orgRegDate: Date | null;
  readonly nextInspectDate: Date | null;
  readonly ladenWeight: number | null;
  readonly unladenWeight: number | null;
  readonly vehicleLength: number | null;
  readonly subGroupCode: string | null;
  readonly franchiseCode: string | null;
  readonly serviceCode: string | null;
}

async function importVehicleMaster(args: Args): Promise<ImportResult> {
  const sheetName = 'Vehicle';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  // Resolve all header indices once.
  const idx = {
    vehicleNo: colIndex(header, 'Vehicle No'),
    description: colIndex(header, 'Description'),
    customerName: colIndex(header, 'Customer Name'),
    insurer: colIndex(header, 'Insurer Name'),
    model: colIndex(header, 'Model'),
    chassis: colIndex(header, 'Chassis No'),
    engine: colIndex(header, 'Engine No'),
    product: colIndex(header, 'Product'),
    stockList: colIndex(header, 'Stock List (Y/N)'),
    spareUnit: colIndex(header, 'SpareUnit'),
    obuUnit: colIndex(header, 'OBU Unit'),
    iuNumber: colIndex(header, 'IU Number'),
    coeExpiry: colIndex(header, 'COE Expiry Date'),
    coePrice: colIndex(header, 'COE Price'),
    buyDate: colIndex(header, 'Buy Date'),
    orgRegDate: colIndex(header, 'Org. Reg Date'),
    nextInspect: colIndex(header, 'Next Inspect Date'),
    laden: colIndex(header, 'Laden Weight'),
    unladen: colIndex(header, 'Unladen Weight'),
    length: colIndex(header, 'Length'),
    subGroup: colIndex(header, 'Sub Group Code'),
    franchise: colIndex(header, 'Franchise Code'),
    service: colIndex(header, 'Service Code'),
  };

  if (idx.vehicleNo < 0) {
    result.errors.push({ row: 1, msg: 'Vehicle master sheet missing "Vehicle No" column' });
    return result;
  }

  const staged: VehicleMasterRow[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;

    const vehicleNumber = trimStr(cellAt(row, idx.vehicleNo));
    if (!vehicleNumber) {
      result.rowsSkipped += 1;
      continue;
    }

    // Model is required on Vehicle (non-null in Prisma). Fall back to
    // Description when the Model column is blank (common for very old rows).
    const modelPrimary = idx.model >= 0 ? trimStr(cellAt(row, idx.model)) : null;
    const modelFallback = idx.description >= 0 ? trimStr(cellAt(row, idx.description)) : null;
    const model = modelPrimary ?? modelFallback;
    if (!model) {
      result.errors.push({ row: rowNum, msg: `Missing Model for ${vehicleNumber}` });
      result.rowsSkipped += 1;
      continue;
    }

    const record: VehicleMasterRow = {
      vehicleNumber,
      model,
      customerName: idx.customerName >= 0 ? trimStr(cellAt(row, idx.customerName)) : null,
      insurerName: idx.insurer >= 0 ? trimStr(cellAt(row, idx.insurer)) : null,
      chassisNo: idx.chassis >= 0 ? trimStr(cellAt(row, idx.chassis)) : null,
      engineNo: idx.engine >= 0 ? trimStr(cellAt(row, idx.engine)) : null,
      product: idx.product >= 0 ? trimStr(cellAt(row, idx.product)) : null,
      stockListYn: idx.stockList >= 0 ? trimStr(cellAt(row, idx.stockList)) : null,
      spareUnit: idx.spareUnit >= 0 ? trimStr(cellAt(row, idx.spareUnit)) : null,
      obuUnit: idx.obuUnit >= 0 ? trimStr(cellAt(row, idx.obuUnit)) : null,
      iuNumber: idx.iuNumber >= 0 ? trimStr(cellAt(row, idx.iuNumber)) : null,
      coeExpiryDate: idx.coeExpiry >= 0 ? excelDate(cellAt(row, idx.coeExpiry)) : null,
      coePrice: idx.coePrice >= 0 ? parseDecimal(cellAt(row, idx.coePrice)) : null,
      buyDate: idx.buyDate >= 0 ? excelDate(cellAt(row, idx.buyDate)) : null,
      orgRegDate: idx.orgRegDate >= 0 ? excelDate(cellAt(row, idx.orgRegDate)) : null,
      nextInspectDate: idx.nextInspect >= 0 ? excelDate(cellAt(row, idx.nextInspect)) : null,
      ladenWeight: idx.laden >= 0 ? parseIntSafe(cellAt(row, idx.laden)) : null,
      unladenWeight: idx.unladen >= 0 ? parseIntSafe(cellAt(row, idx.unladen)) : null,
      vehicleLength: idx.length >= 0 ? parseDecimal(cellAt(row, idx.length)) : null,
      subGroupCode: idx.subGroup >= 0 ? trimStr(cellAt(row, idx.subGroup)) : null,
      franchiseCode: idx.franchise >= 0 ? trimStr(cellAt(row, idx.franchise)) : null,
      serviceCode: idx.service >= 0 ? trimStr(cellAt(row, idx.service)) : null,
    };

    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        await prisma.$transaction(batch.map((v) => writeVehicleMasterRow(v)));
      } catch (err) {
        result.errors.push({ row: -1, msg: `Vehicle batch failed: ${String(err)}` });
      }
    }
  }

  return result;
}

/**
 * Build the `prisma.vehicle.upsert` call for a single master row. The core
 * fields (vehicleNumber, model, customerName) map to the current generated
 * client; extended availability fields (chassisNo, coePrice, etc.) are
 * persisted via a cast because they only exist in `schema.draft.prisma`.
 *
 * TODO(prisma-draft): drop the `as unknown as ...` cast once the draft schema
 * has been `prisma migrate`'d and `prisma generate`'d.
 */
function writeVehicleMasterRow(v: VehicleMasterRow): Prisma.PrismaPromise<unknown> {
  const draftFields = {
    // These belong to schema.draft.prisma additions on Vehicle.
    insurerName: v.insurerName,
    chassisNo: v.chassisNo,
    engineNo: v.engineNo,
    coeExpiryDate: v.coeExpiryDate,
    coePrice: v.coePrice,
    buyDate: v.buyDate,
    orgRegDate: v.orgRegDate,
    ladenWeight: v.ladenWeight,
    unladenWeight: v.unladenWeight,
    vehicleLength: v.vehicleLength,
    subGroupCode: v.subGroupCode,
    franchiseCode: v.franchiseCode,
    serviceCode: v.serviceCode,
    product: v.product,
    stockListYn: v.stockListYn,
    spareUnit: v.spareUnit,
    obuUnit: v.obuUnit,
    iuNumber: v.iuNumber,
  };

  const update = {
    model: v.model,
    customerName: v.customerName,
    ...draftFields,
  } as unknown as Prisma.VehicleUpdateInput;

  const create = {
    vehicleNumber: v.vehicleNumber,
    model: v.model,
    customerName: v.customerName,
    fleetSource: 'AVAILABILITY_WORKBOOK',
    ...draftFields,
  } as unknown as Prisma.VehicleCreateInput;

  return prisma.vehicle.upsert({
    where: { vehicleNumber: v.vehicleNumber },
    update,
    create,
  });
}

/* -------------------------------------------------------------------------- */
/* Agreement → RentalAgreement (insert)                                       */
/* -------------------------------------------------------------------------- */

interface AgreementRow {
  readonly agreementNumber: string;
  readonly description: string | null;
  readonly customerName: string | null;
  readonly customerNumber: string | null;
  readonly product: string | null;
  readonly termCode: string | null;
  readonly vehicleNumber: string | null;
  readonly status: string | null;
  readonly salesman: string | null;
  readonly vehicleReturned: string | null;
  readonly actualStartDate: Date | null;
  readonly endDate: Date | null;
  readonly period: string | null;
  readonly unitRate: number | null;
  readonly periodOfHire: number | null;
  readonly deposit: number | null;
  readonly returnDateTime: Date | null;
  readonly model: string | null;
  readonly chassisNo: string | null;
  readonly engineNo: string | null;
  readonly crmSalesOrder: string | null;
  readonly imNo: string | null;
  readonly renewalOf: string | null;
  readonly transportCharges: number | null;
  readonly ownDamageExcess: number | null;
  readonly entity: string | null;
  readonly customerPoNumber: string | null;
  readonly userRemarks: string | null;
  readonly remarks: string | null;
  readonly terminationReason: string | null;
  readonly statusDate: Date | null;
  readonly user: string | null;
  readonly ccCode: string | null;
  readonly houseAccount: string | null;
  readonly customerContact: string | null;
  readonly preferredVehicleNumber: string | null;
  readonly customer: string | null;
}

async function importAgreements(args: Args): Promise<ImportResult> {
  const sheetName = 'Agreement';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const idx = {
    agreement: colIndex(header, 'Agreement'),
    description: colIndex(header, 'Description'),
    customerName: colIndex(header, 'Customer Name'),
    customerNumber: colIndex(header, 'Customer Number'),
    product: colIndex(header, 'Product'),
    term: colIndex(header, 'Term (L/S)'),
    vehicleNo: colIndex(header, 'Vehicle No'),
    status: colIndex(header, 'Status'),
    salesman: colIndex(header, 'Salesman'),
    vehicleReturned: colIndex(header, 'Vehicle Returned'),
    actualStart: colIndex(header, 'Actual Start Date'),
    endDate: colIndex(header, 'End Date'),
    period: colIndex(header, 'Period'),
    unitRate: colIndex(header, 'Unit Rate'),
    periodOfHire: colIndex(header, 'Period of Hire'),
    deposit: colIndex(header, 'Deposit Amount'),
    returnDateTime: colIndex(header, 'Return Date/Time'),
    model: colIndex(header, 'Model'),
    chassis: colIndex(header, 'Chassis No.'),
    engine: colIndex(header, 'Engine No'),
    crm: colIndex(header, 'CRM Sales order number'),
    imNo: colIndex(header, 'I/M No'),
    renewalOf: colIndex(header, 'Renewal Of'),
    transport: colIndex(header, 'Transport Charges'),
    odExcess: colIndex(header, 'Own Damage Excess'),
    entity: colIndex(header, 'Entity'),
    poNumber: colIndex(header, 'Customer PO Number'),
    userRemarks: colIndex(header, 'User Remarks'),
    remarks: colIndex(header, 'Remarks'),
    termination: colIndex(header, 'Termination Reason'),
    statusDate: colIndex(header, 'Status Date'),
    user: colIndex(header, 'User'),
    ccCode: colIndex(header, 'CC Code'),
    houseAccount: colIndex(header, 'House Account'),
    customerContact: colIndex(header, 'Customer Contact'),
    preferredVehicle: colIndex(header, 'Preferred vehicle number'),
    customer: colIndex(header, 'Customer'),
  };

  if (idx.agreement < 0) {
    result.errors.push({ row: 1, msg: 'Agreement sheet missing "Agreement" column' });
    return result;
  }

  const staged: AgreementRow[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = i + 2;

    const agreementNumber = trimStr(cellAt(row, idx.agreement));
    if (!agreementNumber) {
      result.rowsSkipped += 1;
      continue;
    }
    // Agreement# should be unique. If a dup appears, keep the first and log.
    if (seen.has(agreementNumber)) {
      result.errors.push({ row: rowNum, msg: `Duplicate Agreement# ${agreementNumber}` });
      result.rowsSkipped += 1;
      continue;
    }
    seen.add(agreementNumber);

    const record: AgreementRow = {
      agreementNumber,
      description: idx.description >= 0 ? trimStr(cellAt(row, idx.description)) : null,
      customerName: idx.customerName >= 0 ? trimStr(cellAt(row, idx.customerName)) : null,
      customerNumber: idx.customerNumber >= 0 ? trimStr(cellAt(row, idx.customerNumber)) : null,
      product: idx.product >= 0 ? trimStr(cellAt(row, idx.product)) : null,
      termCode: idx.term >= 0 ? trimStr(cellAt(row, idx.term)) : null,
      vehicleNumber: idx.vehicleNo >= 0 ? trimStr(cellAt(row, idx.vehicleNo)) : null,
      status: idx.status >= 0 ? trimStr(cellAt(row, idx.status)) : null,
      salesman: idx.salesman >= 0 ? trimStr(cellAt(row, idx.salesman)) : null,
      vehicleReturned: idx.vehicleReturned >= 0 ? trimStr(cellAt(row, idx.vehicleReturned)) : null,
      actualStartDate: idx.actualStart >= 0 ? excelDate(cellAt(row, idx.actualStart)) : null,
      endDate: idx.endDate >= 0 ? excelDate(cellAt(row, idx.endDate)) : null,
      period: idx.period >= 0 ? trimStr(cellAt(row, idx.period)) : null,
      unitRate: idx.unitRate >= 0 ? parseDecimal(cellAt(row, idx.unitRate)) : null,
      periodOfHire: idx.periodOfHire >= 0 ? parseIntSafe(cellAt(row, idx.periodOfHire)) : null,
      deposit: idx.deposit >= 0 ? parseDecimal(cellAt(row, idx.deposit)) : null,
      returnDateTime: idx.returnDateTime >= 0 ? excelDate(cellAt(row, idx.returnDateTime)) : null,
      model: idx.model >= 0 ? trimStr(cellAt(row, idx.model)) : null,
      chassisNo: idx.chassis >= 0 ? trimStr(cellAt(row, idx.chassis)) : null,
      engineNo: idx.engine >= 0 ? trimStr(cellAt(row, idx.engine)) : null,
      crmSalesOrder: idx.crm >= 0 ? trimStr(cellAt(row, idx.crm)) : null,
      imNo: idx.imNo >= 0 ? trimStr(cellAt(row, idx.imNo)) : null,
      renewalOf: idx.renewalOf >= 0 ? trimStr(cellAt(row, idx.renewalOf)) : null,
      transportCharges: idx.transport >= 0 ? parseDecimal(cellAt(row, idx.transport)) : null,
      ownDamageExcess: idx.odExcess >= 0 ? parseDecimal(cellAt(row, idx.odExcess)) : null,
      entity: idx.entity >= 0 ? trimStr(cellAt(row, idx.entity)) : null,
      customerPoNumber: idx.poNumber >= 0 ? trimStr(cellAt(row, idx.poNumber)) : null,
      userRemarks: idx.userRemarks >= 0 ? trimStr(cellAt(row, idx.userRemarks)) : null,
      remarks: idx.remarks >= 0 ? trimStr(cellAt(row, idx.remarks)) : null,
      terminationReason: idx.termination >= 0 ? trimStr(cellAt(row, idx.termination)) : null,
      statusDate: idx.statusDate >= 0 ? excelDate(cellAt(row, idx.statusDate)) : null,
      user: idx.user >= 0 ? trimStr(cellAt(row, idx.user)) : null,
      ccCode: idx.ccCode >= 0 ? trimStr(cellAt(row, idx.ccCode)) : null,
      houseAccount: idx.houseAccount >= 0 ? trimStr(cellAt(row, idx.houseAccount)) : null,
      customerContact: idx.customerContact >= 0 ? trimStr(cellAt(row, idx.customerContact)) : null,
      preferredVehicleNumber:
        idx.preferredVehicle >= 0 ? trimStr(cellAt(row, idx.preferredVehicle)) : null,
      customer: idx.customer >= 0 ? trimStr(cellAt(row, idx.customer)) : null,
    };

    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  // TODO(prisma-draft): the `RentalAgreement` model is not yet in
  // `prisma/schema.prisma` nor `schema.draft.prisma`. Until it is added and
  // `prisma generate` is re-run, we log instead of writing. Once the model
  // exists, replace the guarded block with `prisma.rentalAgreement.createMany`.
  if (!args.dryRun && staged.length > 0) {
    const client = prisma as unknown as {
      rentalAgreement?: {
        createMany: (arg: { data: AgreementRow[]; skipDuplicates?: boolean }) => Promise<unknown>;
      };
    };
    if (client.rentalAgreement) {
      for (const batch of chunk(staged, WRITE_BATCH)) {
        try {
          await client.rentalAgreement.createMany({ data: batch, skipDuplicates: true });
        } catch (err) {
          result.errors.push({ row: -1, msg: `RentalAgreement batch failed: ${String(err)}` });
        }
      }
    } else {
      result.errors.push({
        row: -1,
        msg: 'RentalAgreement model not in generated client — add to schema.draft.prisma and re-run prisma generate.',
      });
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Fleet bucket sheets → VehicleStatus                                        */
/* -------------------------------------------------------------------------- */

interface FleetStatusRow {
  readonly vehicleId: string;
  readonly vehicleNumber: string;
  readonly code: string;
  readonly fleetBucket: string;
  readonly dateOut: Date | null;
  readonly dateReadyToReturn: Date | null;
  readonly location: string | null;
  readonly customerName: string | null;
  readonly mileage: number | null;
  readonly notes: string | null;
}

/**
 * Parse a single fleet-bucket sheet into `VehicleStatus` rows.
 *
 * The `Available  ST  TD  Workshop` sheet is a mixed workbook — its first
 * column carries the sub-section header (e.g. "Available", "Completed",
 * "Staff", "Limo", "* Note"). We derive a per-row `fleetBucket` from that
 * column when `sheet.bucket === 'MIXED'`; for every other sheet the bucket is
 * a constant.
 *
 * TODO(daily-standby-headers): the `Daily Standby for Breakdown` sheet has a
 * single-cell title row ("Standby Vehicles") and its real header row lives
 * further down. This importer assumes `headerRowIdx` of `sheet` is correct;
 * override it in `FLEET_BUCKET_SHEETS` once the real header position is
 * confirmed.
 */
async function importFleetBucket(
  sheet: FleetBucketSheet,
  args: Args,
  vehicleMap: VehicleIdMap,
): Promise<ImportResult> {
  const result = emptyResult(sheet.sheetName);
  const matrix = readSheet(FILE, sheet.sheetName);
  const headerRowIdx = sheet.headerRowIdx ?? 0;
  if (matrix.length <= headerRowIdx + 1) return result;

  const header = (matrix[headerRowIdx] ?? []) as unknown[];
  const dataRows = matrix.slice(headerRowIdx + 1);
  result.rowsRead = dataRows.length;

  const idx = {
    // `Vehicle No.` with period — all bucket sheets use this header spelling.
    vehicleNo: colIndex(header, 'Vehicle No.'),
    status: colIndex(header, 'Status'),
    dateOut: colIndex(header, 'Date Out'),
    dateReadyToReturn: colIndex(header, 'Date Ready to Return'),
    location: colIndex(header, 'Location'),
    customer: colIndex(header, 'Customer'),
    // The mixed sheet has two "Mileage" columns (cols 8 and 21) — `colIndex`
    // returns the first, which is the correct one per the header layout.
    mileage: colIndex(header, 'Mileage'),
    remarks: colIndex(header, 'Remarks'),
    // Some sheets use "Remark" (Limo) instead of "Remarks".
    remark: colIndex(header, 'Remark'),
  };

  if (idx.vehicleNo < 0) {
    result.errors.push({
      row: headerRowIdx + 1,
      msg: `Sheet "${sheet.sheetName}" missing "Vehicle No." column`,
    });
    return result;
  }

  const staged: FleetStatusRow[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const rowNum = headerRowIdx + i + 2;

    const vehicleNumber = trimStr(cellAt(row, idx.vehicleNo));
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

    // Resolve bucket: for the mixed ST/TD/Workshop sheet the sub-section name
    // lives in column 0 ("Available", "Staff", "Limo", "* Note", …).
    let fleetBucket = sheet.bucket;
    if (sheet.bucket === 'MIXED') {
      const subSection = trimStr(cellAt(row, 0));
      fleetBucket = normalizeSubSection(subSection);
    }

    const statusCode = idx.status >= 0 ? trimStr(cellAt(row, idx.status)) : null;
    // Notes may come from "Remarks" or "Remark" depending on sheet.
    const notes =
      (idx.remarks >= 0 ? trimStr(cellAt(row, idx.remarks)) : null) ??
      (idx.remark >= 0 ? trimStr(cellAt(row, idx.remark)) : null);

    const record: FleetStatusRow = {
      vehicleId,
      vehicleNumber,
      code: statusCode ?? 'UNKNOWN',
      fleetBucket,
      dateOut: idx.dateOut >= 0 ? excelDate(cellAt(row, idx.dateOut)) : null,
      dateReadyToReturn:
        idx.dateReadyToReturn >= 0 ? excelDate(cellAt(row, idx.dateReadyToReturn)) : null,
      location: idx.location >= 0 ? trimStr(cellAt(row, idx.location)) : null,
      customerName: idx.customer >= 0 ? trimStr(cellAt(row, idx.customer)) : null,
      mileage: idx.mileage >= 0 ? parseIntSafe(cellAt(row, idx.mileage)) : null,
      notes,
    };

    staged.push(record);
    pushSample(result, record);
  }

  result.rowsToWrite = staged.length;

  if (!args.dryRun && staged.length > 0) {
    // TODO(prisma-draft): `fleetBucket` exists only in `schema.draft.prisma`.
    // The cast persists the field once `prisma generate` has been re-run.
    for (const batch of chunk(staged, WRITE_BATCH)) {
      try {
        const data = batch.map((s) => ({
          vehicleId: s.vehicleId,
          code: s.code,
          source: 'AVAILABILITY_WORKBOOK',
          dateOut: s.dateOut,
          dateReadyToReturn: s.dateReadyToReturn,
          notes: s.notes,
          // Draft-only:
          fleetBucket: s.fleetBucket,
          location: s.location,
          customerName: s.customerName,
          mileage: s.mileage,
        })) as unknown as Prisma.VehicleStatusCreateManyInput[];

        await prisma.vehicleStatus.createMany({ data });
      } catch (err) {
        result.errors.push({
          row: -1,
          msg: `VehicleStatus batch failed for ${sheet.sheetName}: ${String(err)}`,
        });
      }
    }
  }

  return result;
}

/**
 * Normalize a sub-section label from the mixed availability sheet into a
 * `fleetBucket` code. Anything we don't recognize becomes the upper-cased
 * sub-section string (`* Note` → `* NOTE`) so downstream UI can still filter.
 *
 * Known col-A values observed in the workbook:
 *   - "Available"                     → AVAILABLE
 *   - "Repo Vehicle - …"              → REPO
 *   - "Completed"                     → COMPLETED
 *   - "New Rental Reservation"        → NEW_RESERVATION
 *   - "Pending Close Rental"          → PENDING_CLOSE
 *   - "JTI"                           → JTI
 *   - "Safe Keeping"                  → SAFE_KEEPING
 *   - "Pending"                       → PENDING
 *   - "Confirmed to Dispose"          → CONFIRMED_DISPOSE
 *   - "Staff"                         → STAFF
 *   - "Limo"                          → LIMO
 *   - "* Note" / legend rows          → NOTE (treated as metadata)
 */
function normalizeSubSection(raw: string | null): string {
  if (!raw) return 'MIXED';
  const upper = raw.toUpperCase();
  if (upper.startsWith('AVAILABLE')) return 'AVAILABLE';
  if (upper.startsWith('REPO')) return 'REPO';
  if (upper === 'COMPLETED') return 'COMPLETED';
  if (upper.includes('NEW RENTAL RESERVATION')) return 'NEW_RESERVATION';
  if (upper.includes('PENDING CLOSE')) return 'PENDING_CLOSE';
  if (upper === 'JTI') return 'JTI';
  if (upper.includes('SAFE KEEPING')) return 'SAFE_KEEPING';
  if (upper === 'PENDING') return 'PENDING';
  if (upper.includes('CONFIRMED TO DISPOSE')) return 'CONFIRMED_DISPOSE';
  if (upper === 'STAFF') return 'STAFF';
  if (upper === 'LIMO') return 'LIMO';
  if (upper.startsWith('*')) return 'NOTE';
  if (upper.startsWith('PROPOSE')) return 'NOTE';
  if (upper.startsWith('MARK FOR DISPOSAL')) return 'NOTE';
  return upper.replace(/\s+/g, '_');
}

/* -------------------------------------------------------------------------- */
/* Legend → docs/legend-ref.json                                              */
/* -------------------------------------------------------------------------- */

/**
 * Dump the `Legend` sheet as a JSON reference file. No DB insert — the
 * downstream UI can import the JSON directly for tooltip copy.
 */
async function exportLegend(args: Args): Promise<ImportResult> {
  const sheetName = 'Legend';
  const result = emptyResult(sheetName);
  const matrix = readSheet(FILE, sheetName);
  if (matrix.length < 2) return result;

  const header = (matrix[0] ?? []) as unknown[];
  const dataRows = matrix.slice(1);
  result.rowsRead = dataRows.length;

  const idxAcronym = colIndex(header, 'Acronym');
  const idxDetails = colIndex(header, 'Details');
  if (idxAcronym < 0 || idxDetails < 0) {
    result.errors.push({ row: 1, msg: 'Legend sheet missing "Acronym" or "Details" column' });
    return result;
  }

  const entries: Array<{ acronym: string; details: string }> = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = (dataRows[i] ?? []) as unknown[];
    const acronym = trimStr(cellAt(row, idxAcronym));
    const details = trimStr(cellAt(row, idxDetails));
    if (!acronym) {
      result.rowsSkipped += 1;
      continue;
    }
    entries.push({ acronym, details: details ?? '' });
    pushSample(result, { acronym, details });
  }

  result.rowsToWrite = entries.length;

  if (!args.dryRun && entries.length > 0) {
    try {
      const outPath = path.resolve(LEGEND_OUTPUT);
      const dir = path.dirname(outPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify({ legend: entries }, null, 2) + '\n', 'utf8');
    } catch (err) {
      result.errors.push({ row: -1, msg: `legend write failed: ${String(err)}` });
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Entrypoint                                                                 */
/* -------------------------------------------------------------------------- */

async function main(): Promise<void> {
  const dryRun = !process.argv.includes('--commit');
  const args: Args = { dryRun };
  process.stdout.write(`[availability] dryRun=${dryRun}\n`);

  // 1) Vehicle master → Vehicle (upsert). Run first so downstream bucket
  //    importers can resolve FK via the freshly-built id map.
  const vehicleResult = await importVehicleMaster(args);

  // 2) Build vehicleNumber → id map. On dry-run this pulls whatever is
  //    currently in the DB; that's fine — rows with no pre-existing vehicle
  //    will be reported as "No Vehicle for X" errors so the operator can see
  //    the expected FK miss rate before committing.
  const vehicleMap = await loadVehicleIdMap();

  // 3) Agreements → RentalAgreement (independent of vehicle map).
  const agreementResult = await importAgreements(args);

  // 4) Every fleet-bucket sheet → VehicleStatus. Run sequentially so the
  //    output log stays deterministic even when errors are many.
  const bucketResults: ImportResult[] = [];
  for (const sheet of FLEET_BUCKET_SHEETS) {
    bucketResults.push(await importFleetBucket(sheet, args, vehicleMap));
  }

  // 5) Legend → docs/legend-ref.json.
  const legendResult = await exportLegend(args);

  printReport([vehicleResult, agreementResult, ...bucketResults, legendResult]);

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
