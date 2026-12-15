/**
 * Dynamic Fleet Excel-upload importer.
 *
 * Powers the Settings → "Upload Fleet Sheet" workflow: a user drops an .xlsx,
 * the server suggests a header→field mapping, the user confirms it, and the
 * confirmed rows are UPSERTED into fc_fleet_listing (keyed by vehicle_no).
 *
 * Unlike fleetListingImport.ts (the Maximo MERGE that wipes stale rows), this
 * importer is UPSERT-ONLY — it never deletes. A user may legitimately upload a
 * partial sheet covering only a subset of the fleet, and untouched rows must
 * survive.
 *
 * After each row upsert, the fields shared with the `vehicles` master
 * (customer_name, model, cce_owner, backup_owner) are best-effort synced so
 * Command Center / Workshop / mobile stay consistent — mirroring the cascade
 * already implemented in PATCH /api/fleet — and a plate with no `vehicles`
 * row yet gets one, copied from its listing row.
 *
 * Stateless: the preview and commit routes both re-parse the uploaded buffer;
 * the client re-sends the file plus the confirmed mapping on commit.
 */

import { readWorkbook, rowsToObjects, writeWorkbook } from '@/lib/spreadsheet';
import { getPool, sql } from '@/lib/db';
import { cleanCellText, withoutSpreadsheetError } from '@/lib/spreadsheetErrors';
import { toIsoDateDayFirst } from '@/lib/format/sheetDate';
import { loadCceNormalizer, loadSalesmanNormalizer, type NameNormalizer } from './nameNormalization';

export type TargetFieldType = 'text' | 'date' | 'yesno' | 'number';

export interface TargetField {
  key: string;
  label: string;
  required: boolean;
  type: TargetFieldType;
}

/**
 * The fc_fleet_listing columns a user is allowed to upload. Column names and
 * types verified against fleetListingImport.ts (the Maximo MERGE) and the
 * fc_fleet_listing→vehicles cascade in src/app/api/fleet/route.ts. Note the
 * CCE owner columns on fc_fleet_listing are cce_customer / backup_cce.
 */
export const TARGET_FIELDS: TargetField[] = [
  { key: 'vehicle_no', label: 'Vehicle No', required: true, type: 'text' },
  { key: 'customer_name', label: 'Customer Name', required: false, type: 'text' },
  { key: 'model', label: 'Model', required: false, type: 'text' },
  { key: 'vehicle_type', label: 'Vehicle Type', required: false, type: 'text' },
  { key: 'workshop', label: 'Workshop', required: false, type: 'text' },
  { key: 'salesman', label: 'Salesman', required: false, type: 'text' },
  { key: 'cce_customer', label: 'CCE Customer', required: false, type: 'text' },
  { key: 'backup_cce', label: 'Backup CCE', required: false, type: 'text' },
  { key: 'reg_date', label: 'Reg Date', required: false, type: 'date' },
  { key: 'reg_year', label: 'Reg Year', required: false, type: 'text' },
  { key: 'contract_start_date', label: 'Contract Start Date', required: false, type: 'date' },
  { key: 'contract_end_date', label: 'Contract End Date', required: false, type: 'date' },
  { key: 'coe_end', label: 'COE End', required: false, type: 'date' },
  { key: 'lta_open_date', label: 'LTA Open Date', required: false, type: 'date' },
  { key: 'lta_due_date', label: 'LTA Due Date', required: false, type: 'date' },
  { key: 'next_servicing_date', label: 'Next Servicing Date', required: false, type: 'date' },
  { key: 'with_car_track', label: 'With Car Track', required: false, type: 'yesno' },
  { key: 'age_of_vehicle', label: 'Age Of Vehicle', required: false, type: 'number' },
  { key: 'remarks_1', label: 'Remarks 1', required: false, type: 'text' },
  { key: 'user_remarks', label: 'User Remarks', required: false, type: 'text' },
  // Full coverage of the "CCE Fleet Listing" workbook export — labels match
  // the workbook headers so every column auto-maps on upload.
  { key: 'accident_to', label: 'Accident To', required: false, type: 'text' },
  { key: 'towing_vendor', label: 'Towing Vendor', required: false, type: 'text' },
  { key: 'tow_phone', label: 'Tow Phone', required: false, type: 'text' },
  { key: 'avp_due_date', label: 'AVP Due Date', required: false, type: 'date' },
  { key: 'servicing_interval_months', label: 'Servicing Interval (Months)', required: false, type: 'text' },
  { key: 'servicing_interval_km', label: 'Servicing Interval (KM)', required: false, type: 'text' },
  { key: 'avp_days_to_due', label: 'AVP Days going to Due', required: false, type: 'text' },
  { key: 'lta_days_to_due', label: 'LTA Days going to Due', required: false, type: 'text' },
  { key: 'lta_arranged', label: 'LTA Arranged', required: false, type: 'text' },
  { key: 'servicing_days_to_due', label: 'Servicing Days going to Due', required: false, type: 'text' },
  { key: 'servicing_overdue', label: 'Servicing Over Due', required: false, type: 'text' },
  { key: 'servicing_cannot_miss', label: 'Servicing Cannot Miss', required: false, type: 'text' },
  { key: 'dps_fmp', label: 'DPS FMP', required: false, type: 'text' },
  { key: 'no_repl_clause', label: 'No Repl/C&D/Termination Clause', required: false, type: 'text' },
  { key: 'last_servicing_date', label: 'Last Servicing Date', required: false, type: 'date' },
  { key: 'last_servicing_mileage', label: 'Last Servicing Mileage', required: false, type: 'text' },
  { key: 'next_servicing_mileage', label: 'Next Servicing Mileage', required: false, type: 'text' },
  { key: 'servicing_app_booked', label: 'Servicing App Booked', required: false, type: 'text' },
  { key: 'vehicle_recall', label: 'Vehicle Recall', required: false, type: 'text' },
  { key: 'vep_install', label: 'VEP Install', required: false, type: 'text' },
  { key: 'pic_contract', label: 'PIC Contract (Ops Remarks)', required: false, type: 'text' },
  { key: 'accident_repair', label: 'Accident Repair', required: false, type: 'text' },
  { key: 'warranty_remarks', label: 'Vehicle Warranty Remarks', required: false, type: 'text' },
  { key: 'remarks_2', label: 'Remarks 2', required: false, type: 'text' },
  { key: 'key_remote', label: 'Key Issue to Customer Remote Only', required: false, type: 'text' },
  { key: 'key_manual', label: 'Customer Manual Key Only', required: false, type: 'text' },
  { key: 'key_press_remote', label: 'Key Press Remote Only', required: false, type: 'text' },
  { key: 'key_press_manual', label: 'Key Press Manual Key Only', required: false, type: 'text' },
  { key: 'obu_install_by', label: 'OBU Install By', required: false, type: 'text' },
  { key: 'servicing_due_month', label: 'Servicing Due Month', required: false, type: 'text' },
  { key: 'servicing_due_year', label: 'Servicing Due Year', required: false, type: 'text' },
  { key: 'work_week', label: 'WorkWeek', required: false, type: 'text' },
  { key: 'type_of_vehicle', label: 'Type of Vehicle', required: false, type: 'text' },
  { key: 'transport_charges', label: 'Transport Charges', required: false, type: 'text' },
  { key: 'obu_number', label: 'OBU Number', required: false, type: 'text' },
  { key: 'fuel_type', label: 'Fuel Type', required: false, type: 'text' },
];

const TARGET_KEYS = new Set(TARGET_FIELDS.map((f) => f.key));
const TARGET_TYPE_BY_KEY: Record<string, TargetFieldType> = Object.fromEntries(
  TARGET_FIELDS.map((f) => [f.key, f.type]),
);

/** SQL binding metadata per target column. NVarChar lengths match the importer. */
const COLUMN_SQL: Record<string, { length: number }> = {
  vehicle_no: { length: 50 },
  customer_name: { length: 500 },
  model: { length: 255 },
  vehicle_type: { length: 50 },
  workshop: { length: 255 },
  salesman: { length: 100 },
  cce_customer: { length: 255 },
  backup_cce: { length: 255 },
  reg_date: { length: 100 },
  reg_year: { length: 10 },
  contract_start_date: { length: 100 },
  contract_end_date: { length: 100 },
  coe_end: { length: 100 },
  lta_open_date: { length: 100 },
  lta_due_date: { length: 100 },
  next_servicing_date: { length: 100 },
  with_car_track: { length: 200 },
  age_of_vehicle: { length: 50 },
  remarks_1: { length: 2000 },
  user_remarks: { length: 2000 },
  accident_to: { length: 255 },
  towing_vendor: { length: 500 },
  tow_phone: { length: 500 },
  avp_due_date: { length: 100 },
  servicing_interval_months: { length: 50 },
  servicing_interval_km: { length: 50 },
  avp_days_to_due: { length: 50 },
  lta_days_to_due: { length: 50 },
  lta_arranged: { length: 1000 },
  servicing_days_to_due: { length: 50 },
  servicing_overdue: { length: 100 },
  servicing_cannot_miss: { length: 500 },
  dps_fmp: { length: 200 },
  no_repl_clause: { length: 2000 },
  last_servicing_date: { length: 100 },
  last_servicing_mileage: { length: 50 },
  next_servicing_mileage: { length: 50 },
  servicing_app_booked: { length: 1000 },
  vehicle_recall: { length: 1000 },
  vep_install: { length: 200 },
  pic_contract: { length: 1000 },
  accident_repair: { length: 500 },
  warranty_remarks: { length: 2000 },
  remarks_2: { length: 2000 },
  key_remote: { length: 100 },
  key_manual: { length: 100 },
  key_press_remote: { length: 100 },
  key_press_manual: { length: 100 },
  obu_install_by: { length: 500 },
  servicing_due_month: { length: 20 },
  servicing_due_year: { length: 10 },
  work_week: { length: 10 },
  type_of_vehicle: { length: 100 },
  transport_charges: { length: 2000 },
  obu_number: { length: 100 },
  fuel_type: { length: 100 },
};

// fc_fleet_listing target column -> vehicles master column (shared fields only).
const VEHICLE_SYNC_COLS: Record<string, string> = {
  customer_name: 'customer_name',
  model: 'model',
  cce_customer: 'cce_owner',
  backup_cce: 'backup_owner',
};

const MAX_ROW_ERRORS = 50;
const SAMPLE_ROW_COUNT = 10;

/**
 * Last Servicing columns a CCE may have corrected by hand on the Fleet row
 * (last_servicing_source = 'MANUAL', PATCH /api/fleet/[id]/servicing). The
 * sheet is a snapshot that lags such a fix, so a MANUAL figure is kept unless
 * the sheet carries a strictly newer servicing date.
 */
const MANUAL_SERVICING_COLS = new Set(['last_servicing_mileage', 'last_servicing_date']);

const DB_SERVICING_DATE = "TRY_CONVERT(date, NULLIF(LTRIM(RTRIM(t.last_servicing_date)), ''), 23)";

/** SQL predicate (over MERGE aliases t/src) — true when the row's MANUAL figure wins. */
function manualServicingKeepPredicate(writeCols: readonly string[]): string {
  // An unmapped sheet date can never be "newer", so the correction stands.
  const sheetDate = writeCols.includes('last_servicing_date')
    ? "TRY_CONVERT(date, NULLIF(LTRIM(RTRIM(src.last_servicing_date)), ''), 23)"
    : 'NULL';
  return `(t.last_servicing_source = 'MANUAL' AND (${sheetDate} IS NULL OR ${DB_SERVICING_DATE} IS NULL OR ${sheetDate} <= ${DB_SERVICING_DATE}))`;
}

// ── Field coercion helpers (ported from fleetListingImport.ts) ─────────────

/** Trimmed text; blank, "NULL" and spreadsheet error literals ("#N/A") → null. */
const s = cleanCellText;

/**
 * A date cell → 'yyyy-MM-dd', read day-first and timezone-safe (see
 * sheetDate.ts). Text that is not a whole, real date ("TBC", "Mar 2024",
 * "31/02/2026") comes back as `unparsed`: the caller keeps the raw text and
 * reports the cell instead of writing a guessed or shifted date.
 */
type DateCell = { value: string | null; unparsed: boolean };

/** Every date column on fc_fleet_listing is NVARCHAR(100). */
const DATE_TEXT_MAX = 100;

function toDateCell(v: unknown, maxLength = DATE_TEXT_MAX): DateCell {
  const iso = toIsoDateDayFirst(v, { allowSerial: true });
  if (iso) return { value: iso, unparsed: false };
  const raw = s(v);
  return raw ? { value: raw.slice(0, maxLength), unparsed: true } : { value: null, unparsed: false };
}

/** Coerce a spreadsheet truthiness/Yes-No into the canonical "Yes"/"No". */
function yesNo(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return null;
    return v > 0 ? 'Yes' : 'No';
  }
  const str = String(v).trim().toLowerCase();
  if (str === '' || str === 'null') return null;
  if (['yes', 'y', 'true', '1', 'x', 'installed', 'with'].includes(str)) return 'Yes';
  if (['no', 'n', 'false', '0', 'none', 'without'].includes(str)) return 'No';
  return str.startsWith('y') ? 'Yes' : 'No';
}

/** Coerce to an integer string (age etc.); null when not numeric. */
function numeric(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  const n = parseFloat(str);
  if (Number.isNaN(n)) return null;
  return String(Math.trunc(n));
}

function coerce(type: TargetFieldType, raw: unknown): string | null {
  // "#N/A" would otherwise read as "No" in a yes/no column.
  const value = withoutSpreadsheetError(raw);
  switch (type) {
    case 'date':
      return toDateCell(value).value;
    case 'yesno':
      return yesNo(value);
    case 'number':
      return numeric(value);
    case 'text':
    default:
      return s(value);
  }
}


// ── Roster name standardization ─────────────────────────────────────────────
// CCE / Backup CCE / Salesman cells arrive decorated and inconsistently cased
// ("Effendy-YJ", "Rick-ST/AIG", "JacksonTayJK"); imports standardize them to
// the fc_cce_users / fc_salespersons canonical spellings. Unmatched values
// pass through verbatim.
const PEOPLE_FIELDS: Array<{ key: string; roster: 'cce' | 'salesman' }> = [
  { key: 'cce_customer', roster: 'cce' },
  { key: 'backup_cce', roster: 'cce' },
  { key: 'salesman', roster: 'salesman' },
];

async function loadNormalizers(): Promise<{ cce: NameNormalizer; salesman: NameNormalizer }> {
  const pool = await getPool();
  const [cce, salesman] = await Promise.all([loadCceNormalizer(pool), loadSalesmanNormalizer(pool)]);
  return { cce, salesman };
}

// ── Header fuzzy matching ──────────────────────────────────────────────────

/** Normalize a header for synonym matching: lowercase, strip non-alphanumerics. */
function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Synonyms keyed by target field. Each value is a list of normalized header
 * candidates (already passed through normalizeHeader-style stripping).
 */
const SYNONYMS: Record<string, string[]> = {
  vehicle_no: ['vehicleno', 'vehiclenumber', 'vehicle', 'plate', 'platenumber', 'plateno', 'regno', 'registrationno', 'registrationnumber', 'vehicleregno', 'carplate'],
  customer_name: ['customername', 'customer', 'custname', 'client', 'clientname', 'company', 'companyname', 'hirer'],
  model: ['model', 'makemodel', 'makeandmodel', 'make', 'vehiclemodel', 'carmodel'],
  // NOTE: 'typeofvehicle' deliberately absent — it belongs to the separate
  // type_of_vehicle column (both exist on fc_fleet_listing and in the workbook).
  vehicle_type: ['vehicletype', 'type', 'vehiclecategory', 'category', 'class'],
  workshop: ['workshop', 'contractworkshop', 'workshopname', 'servicecentre', 'servicecenter'],
  salesman: ['salesman', 'salesperson', 'sales', 'salesrep', 'accountmanager'],
  cce_customer: ['ccecustomer', 'cce', 'cceowner', 'cceofficer', 'customercoordinator', 'coordinator'],
  backup_cce: ['backupcce', 'backup', 'backupccecustomer', 'backupcceowner', 'secondarycce', 'backupcoordinator', 'backupowner'],
  reg_date: ['regdate', 'registrationdate', 'dateregistered', 'firstregdate', 'dateofregistration'],
  reg_year: ['regyear', 'registrationyear', 'yearofregistration', 'yearmfg', 'manufactureyear', 'yearmade', 'year'],
  contract_start_date: ['contractstartdate', 'contractstart', 'startdate', 'leasestart', 'leasestartdate', 'rentalstart'],
  contract_end_date: ['contractenddate', 'contractend', 'enddate', 'leaseend', 'leaseenddate', 'rentalend', 'contractexpiry'],
  coe_end: ['coeend', 'coe', 'coeexpiry', 'coeexpirydate', 'coeenddate', 'coeexpiration'],
  lta_open_date: ['ltaopendate', 'ltaopen', 'ltastartdate', 'ltainspectionopendate', 'lastinspectiondate', 'lastinspectdate', 'lastinspection'],
  lta_due_date: ['ltaduedate', 'ltadue', 'ltadeadline', 'ltainspectionduedate', 'nextinspectiondate', 'nextinspectdate', 'inspectiondue'],
  next_servicing_date: ['nextservicingdate', 'nextservice', 'nextservicedate', 'nextservicing', 'servicedue', 'servicingdue', 'nextservicedue'],
  with_car_track: ['withcartrack', 'withcartrackgps', 'cartrack', 'gps', 'gpsbox', 'gpsinstalled', 'tracker', 'obu', 'hasgps', 'withgps'],
  lta_arranged: ['ltaarranged', 'ltainspectionarranged'],
  avp_days_to_due: ['avpinspectiondaysgoingtodue', 'avpdaystodue'],
  lta_days_to_due: ['ltainspectiondaysgoingtodue', 'ltadaystodue'],
  vep_install: ['vepinstall', 'vep', 'vepinstalled', 'vepstatus', 'malaysiavep'],
  pic_contract: ['piccontract', 'piccontractopsremarks', 'opsremarks'],
  servicing_cannot_miss: ['servicingcannotmiss', 'cannotmiss'],
  accident_repair: ['accidentrepair'],
  warranty_remarks: ['vehiclewarrantyremarks', 'warrantyremarks', 'warranty'],
  obu_number: ['obunumber', 'obuno', 'iunumber', 'iuno', 'iuunit', 'obuunit'],
  fuel_type: ['fueltype', 'fuel'],
  age_of_vehicle: ['ageofvehicle', 'age', 'vehicleage', 'agevehicle'],
  remarks_1: ['remarks1', 'remarks', 'remark', 'notes', 'note', 'internalremarks', 'comment', 'comments'],
  user_remarks: ['userremarks', 'userremark', 'agreementremarks', 'customerremarks', 'externalremarks'],
};

// Pre-build a reverse lookup of exact normalized synonym -> target key.
const SYNONYM_TO_KEY: Record<string, string> = {};
for (const [key, list] of Object.entries(SYNONYMS)) {
  for (const syn of list) {
    if (!(syn in SYNONYM_TO_KEY)) SYNONYM_TO_KEY[syn] = key;
  }
  // The field's own label/key should also self-match.
  if (!(key in SYNONYM_TO_KEY)) SYNONYM_TO_KEY[normalizeHeader(key)] = key;
}
for (const f of TARGET_FIELDS) {
  const nk = normalizeHeader(f.key);
  if (!(nk in SYNONYM_TO_KEY)) SYNONYM_TO_KEY[nk] = f.key;
  const nl = normalizeHeader(f.label);
  if (!(nl in SYNONYM_TO_KEY)) SYNONYM_TO_KEY[nl] = f.key;
}

/**
 * Generic one-word synonyms that only count as an exact header. As substrings
 * they mis-map unrelated columns ("Claim Type", "Rental Category" → Vehicle
 * Type, "Mileage" → Age), which is how lookup columns full of "#N/A" landed
 * in vehicle_type.
 */
const EXACT_ONLY_SYNONYMS = new Set(['type', 'category', 'class', 'age']);

/** Resolve a single header to a target key (or null when no confident match). */
function matchHeader(header: string): string | null {
  const norm = normalizeHeader(header);
  if (!norm) return null;

  // 1. Exact normalized match against synonyms / labels / keys.
  if (SYNONYM_TO_KEY[norm]) return SYNONYM_TO_KEY[norm];

  // 2. The header contains a known synonym, longest synonym first to avoid
  //    greedy mis-hits (e.g. "backup cce" must beat "cce"). Skip very short
  //    synonyms (<3 chars). The reverse direction (a synonym containing the
  //    header) is deliberately not used: it only ever turned fragments into
  //    wrong guesses ("Status" → VEP Install, "No." → No Repl clause).
  const candidates = Object.keys(SYNONYM_TO_KEY)
    .filter((syn) => syn.length >= 3 && !EXACT_ONLY_SYNONYMS.has(syn))
    .sort((a, b) => b.length - a.length);
  for (const syn of candidates) {
    if (norm.includes(syn)) return SYNONYM_TO_KEY[syn];
  }
  return null;
}

/**
 * Auto-suggest a header→target mapping. Each Excel header maps to at most one
 * target key, and each target key is claimed by at most one header (first
 * confident header wins).
 */
export function suggestMapping(headers: string[]): Record<string, string | null> {
  const mapping: Record<string, string | null> = {};
  const claimed = new Set<string>();
  for (const header of headers) {
    const key = matchHeader(header);
    if (key && !claimed.has(key)) {
      mapping[header] = key;
      claimed.add(key);
    } else {
      mapping[header] = null;
    }
  }
  return mapping;
}

// ── Workbook parsing ───────────────────────────────────────────────────────

export interface ParsedWorkbook {
  headers: string[];
  rows: Record<string, unknown>[];
}

/**
 * Read the first non-empty sheet. Headers come from row 1; data rows are
 * returned as objects keyed by header (SheetJS-style object mode, null for blanks).
 */
export async function parseWorkbook(buffer: Buffer): Promise<ParsedWorkbook> {
  const wb = await readWorkbook(buffer, { dates: 'text' });
  if (wb.sheetNames.length === 0) {
    return { headers: [], rows: [] };
  }

  for (const name of wb.sheetNames) {
    const sheet = wb.sheets.get(name);
    if (!sheet) continue;

    const rows = rowsToObjects(sheet.rows);
    if (rows.length === 0) continue;

    // Header order from the sheet's first row (object keys can reorder).
    const headerRow = sheet.rows[0] ?? [];
    const headers = headerRow.flatMap((h) => {
      const t = h === null || h === undefined ? '' : String(h).trim();
      return t.length > 0 ? [t] : [];
    });

    if (headers.length === 0) continue;
    return { headers, rows };
  }

  return { headers: [], rows: [] };
}

// ── Preview ────────────────────────────────────────────────────────────────

export interface PreviewResult {
  headers: string[];
  suggestedMapping: Record<string, string | null>;
  targetFields: TargetField[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
  newCount: number;
  updateCount: number;
}

/**
 * Every plate carries a digit. A Vehicle No cell without one is a section
 * heading in the sheet ("New Cars"), not a vehicle — skipped, not flagged.
 */
function isPlate(value: string): boolean {
  return /\d/.test(value);
}

/** Read the header from a row using the supplied mapping (header→targetKey). */
function extractVehicleNo(
  row: Record<string, unknown>,
  vehicleNoHeaders: string[],
): string | null {
  for (const header of vehicleNoHeaders) {
    const v = s(row[header]);
    if (v) return v;
  }
  return null;
}

export async function previewUpload(buffer: Buffer): Promise<PreviewResult> {
  const { headers, rows } = await parseWorkbook(buffer);
  const suggestedMapping = suggestMapping(headers);

  // Headers the suggested mapping routes to vehicle_no.
  const vehicleNoHeaders = Object.entries(suggestedMapping).flatMap(([header, key]) =>
    key === 'vehicle_no' ? [header] : [],
  );

  // Collect distinct vehicle_no values to classify new vs. update.
  const plates: string[] = [];
  const seen = new Set<string>();
  if (vehicleNoHeaders.length > 0) {
    for (const row of rows) {
      const plate = extractVehicleNo(row, vehicleNoHeaders);
      if (plate && isPlate(plate) && !seen.has(plate.toUpperCase())) {
        seen.add(plate.toUpperCase());
        plates.push(plate);
      }
    }
  }

  const existing = await fetchExistingIds(plates);
  let newCount = 0;
  let updateCount = 0;
  for (const plate of plates) {
    if (existing.has(plate)) updateCount++;
    else newCount++;
  }

  // Standardize people names in the sample so the preview shows what will be
  // imported (headers whose suggested target is a CCE/salesman field).
  const normalizers = await loadNormalizers();
  const peopleHeaderRoster: Record<string, 'cce' | 'salesman'> = {};
  for (const [header, key] of Object.entries(suggestedMapping)) {
    const pf = PEOPLE_FIELDS.find((f) => f.key === key);
    if (pf) peopleHeaderRoster[header] = pf.roster;
  }
  const sampleRows = rows.slice(0, SAMPLE_ROW_COUNT).map((row) => {
    const out: Record<string, unknown> = { ...row };
    for (const [header, roster] of Object.entries(peopleHeaderRoster)) {
      const v = row[header];
      if (typeof v === 'string' && v.trim()) out[header] = normalizers[roster](v);
    }
    return out;
  });

  return {
    headers,
    suggestedMapping,
    targetFields: TARGET_FIELDS,
    sampleRows,
    totalRows: rows.length,
    newCount,
    updateCount,
  };
}

/** Look up which of the given vehicle_no values already exist (by id=vehicle_no). */
async function fetchExistingIds(plates: string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  if (plates.length === 0) return existing;

  const pool = await getPool();
  // Chunk to keep parameter counts reasonable.
  const CHUNK = 500;
  for (let i = 0; i < plates.length; i += CHUNK) {
    const chunk = plates.slice(i, i + CHUNK);
    const req = pool.request();
    const params = chunk.map((plate, idx) => {
      const p = `id${idx}`;
      req.input(p, sql.NVarChar(100), plate);
      return `@${p}`;
    });
    const result = await req.query(
      `SELECT id FROM fc_fleet_listing WHERE id IN (${params.join(', ')})`,
    );
    for (const row of result.recordset as Array<{ id: unknown }>) {
      if (typeof row.id === 'string') existing.add(row.id);
    }
  }
  return existing;
}

// ── Commit ─────────────────────────────────────────────────────────────────

export interface CommitResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  syncedVehicles: number;
  /** People-name cells standardized to roster spellings during this import. */
  normalizedNames: number;
  /** Plates whose manual Last Servicing correction outranked the sheet's figure. */
  keptManualServicing: string[];
  /**
   * Date cells that were not a whole, real date ("TBC", "Mar 2024",
   * "31/02/2026"). Their text is stored as written — never a guessed date.
   * `unparsedDates` lists the first MAX_ROW_ERRORS; the count is the total.
   */
  unparsedDateCount: number;
  unparsedDates: UnparsedDateCell[];
}

export interface UnparsedDateCell {
  /** Spreadsheet row number (header is row 1). */
  row: number;
  field: string;
  value: string;
}

/**
 * Validate and normalize a user-supplied mapping into header→targetKey pairs,
 * dropping any entry whose target isn't a known field. Each target key is kept
 * at most once (first header wins) to keep the per-row record unambiguous.
 */
function sanitizeMapping(
  mapping: Record<string, string | null | undefined>,
): Array<{ header: string; key: string }> {
  const pairs: Array<{ header: string; key: string }> = [];
  const claimed = new Set<string>();
  for (const [header, key] of Object.entries(mapping)) {
    if (!key || !TARGET_KEYS.has(key)) continue;
    if (claimed.has(key)) continue;
    claimed.add(key);
    pairs.push({ header, key });
  }
  return pairs;
}

export async function commitUpload(
  buffer: Buffer,
  mapping: Record<string, string | null | undefined>,
  actorUserId: number,
): Promise<CommitResult> {
  // actorUserId is part of the import contract (the route passes user.userId);
  // reserved for future audit logging of upload commits.
  void actorUserId;

  const { rows } = await parseWorkbook(buffer);
  const pairs = sanitizeMapping(mapping);
  const errors: string[] = [];

  const vehicleNoPair = pairs.find((p) => p.key === 'vehicle_no');
  if (!vehicleNoPair) {
    return {
      created: 0,
      updated: 0,
      skipped: rows.length,
      errors: ['Mapping must include a Vehicle No column.'],
      syncedVehicles: 0,
      normalizedNames: 0,
      keptManualServicing: [],
      unparsedDateCount: 0,
      unparsedDates: [],
    };
  }

  const normalizers = await loadNormalizers();
  let skipped = 0;
  let normalizedNames = 0;
  let unparsedDateCount = 0;
  const unparsedDates: UnparsedDateCell[] = [];

  // Build coerced + roster-standardized records in memory. Duplicate plates:
  // the LAST sheet row wins (same net result as the old per-row upsert loop).
  const recordByPlate = new Map<string, Record<string, string | null>>();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    // Spreadsheet row number for human-friendly errors (1-based + header row).
    const rowNum = i + 2;

    const plate = s(row[vehicleNoPair.header]);
    if (!plate) {
      skipped++;
      if (errors.length < MAX_ROW_ERRORS) {
        errors.push(`Row ${rowNum}: missing Vehicle No — skipped.`);
      }
      continue;
    }
    if (!isPlate(plate)) {
      skipped++;
      continue;
    }

    const record: Record<string, string | null> = {};
    for (const { header, key } of pairs) {
      if (TARGET_TYPE_BY_KEY[key] !== 'date') {
        record[key] = coerce(TARGET_TYPE_BY_KEY[key], row[header]);
        continue;
      }
      const cell = toDateCell(withoutSpreadsheetError(row[header]), COLUMN_SQL[key]?.length);
      record[key] = cell.value;
      if (cell.unparsed && cell.value) {
        unparsedDateCount++;
        if (unparsedDates.length < MAX_ROW_ERRORS) unparsedDates.push({ row: rowNum, field: key, value: cell.value });
      }
    }
    record.vehicle_no = plate;

    // Standardize CCE / Backup CCE / Salesman to roster spellings.
    for (const pf of PEOPLE_FIELDS) {
      const before = record[pf.key];
      if (before) {
        const after = normalizers[pf.roster](before);
        if (after !== before) {
          record[pf.key] = after;
          normalizedNames++;
        }
      }
    }

    recordByPlate.set(plate.toUpperCase(), record);
  }

  const records = Array.from(recordByPlate.values());
  if (records.length === 0) {
    return { created: 0, updated: 0, skipped, errors, syncedVehicles: 0, normalizedNames, keptManualServicing: [], unparsedDateCount, unparsedDates };
  }

  // Classify new vs update up front (the set-based MERGE below has no
  // per-row OUTPUT to count from).
  const existing = await fetchExistingIds(records.map((r) => r.vehicle_no as string));
  let created = 0;
  let updated = 0;
  for (const r of records) {
    if (existing.has(r.vehicle_no as string)) updated++;
    else created++;
  }

  // Columns being written (vehicle_no always present).
  const cols = new Set<string>(['vehicle_no']);
  for (const { key } of pairs) cols.add(key);
  const writeCols = Array.from(cols);

  // Bulk path: one bulk insert into a temp table + one MERGE + one vehicles
  // UPDATE — three round trips total instead of two per row (the old loop
  // took minutes on a ~1.6k-row workbook against the remote SQL Server).
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let syncedVehicles = 0;
  let keptManualServicing: string[] = [];
  const servicingMapped = writeCols.some((col) => MANUAL_SERVICING_COLS.has(col));
  const keepManual = manualServicingKeepPredicate(writeCols);
  try {
    const temp = new sql.Table('#fleet_upload');
    temp.create = true;
    for (const col of writeCols) {
      const meta = COLUMN_SQL[col] ?? { length: 500 };
      temp.columns.add(col, sql.NVarChar(meta.length), { nullable: col !== 'vehicle_no' });
    }
    for (const r of records) {
      temp.rows.add(...writeCols.map((col) => r[col] ?? null));
    }
    await new sql.Request(tx).bulk(temp);

    if (servicingMapped) {
      const keptResult = await new sql.Request(tx).query(`
        SELECT t.id
        FROM fc_fleet_listing t
        INNER JOIN #fleet_upload src ON t.id = src.vehicle_no COLLATE DATABASE_DEFAULT
        WHERE ${keepManual}
      `);
      keptManualServicing = ((keptResult.recordset ?? []) as Array<{ id: unknown }>)
        .flatMap((r) => (typeof r.id === 'string' ? [r.id] : []));
    }

    const updateAssignments = writeCols
      .map((col) => (MANUAL_SERVICING_COLS.has(col)
        ? `${col} = CASE WHEN ${keepManual} THEN t.${col} ELSE src.${col} END`
        : `${col} = src.${col}`))
      .concat('updated_at = GETDATE()')
      .join(',\n              ');
    const insertCols = ['id', ...writeCols, 'created_at', 'updated_at'];
    const insertVals = ['src.vehicle_no', ...writeCols.map((c) => `src.${c}`), 'GETDATE()', 'GETDATE()'];

    await new sql.Request(tx).query(`
      MERGE fc_fleet_listing AS t
      USING #fleet_upload AS src ON t.id = src.vehicle_no COLLATE DATABASE_DEFAULT
      WHEN MATCHED THEN UPDATE SET
              ${updateAssignments}
      WHEN NOT MATCHED THEN
        INSERT (${insertCols.join(', ')})
        VALUES (${insertVals.join(', ')});
    `);

    // Best-effort sync of shared fields to the `vehicles` master, set-based.
    const mappedKeys = new Set(pairs.map((p) => p.key));
    // vehicles.model is NOT NULL: a blank sheet Model keeps the stored one
    // rather than failing the whole import.
    const syncClauses = Object.entries(VEHICLE_SYNC_COLS).flatMap(([fleetKey, vehicleCol]) => {
      if (!mappedKeys.has(fleetKey)) return [];
      return vehicleCol === 'model'
        ? [`model = COALESCE(NULLIF(LTRIM(RTRIM(src.model)), ''), v.model)`]
        : [`${vehicleCol} = src.${fleetKey}`];
    });
    if (syncClauses.length > 0) {
      const syncResult = await new sql.Request(tx).query(`
        UPDATE v SET ${syncClauses.join(', ')}, updated_at = GETDATE()
        FROM vehicles v
        INNER JOIN #fleet_upload src ON v.vehicle_number = src.vehicle_no COLLATE DATABASE_DEFAULT;
        SELECT @@ROWCOUNT AS n;
      `);
      syncedVehicles = (syncResult.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;
    }

    // Dual vehicle master: a plate new to the fleet listing also needs its
    // `vehicles` row, or every Prisma-backed path (mobile recovery create,
    // workshop check-in, breakdown cases) treats it as unknown. Copied from
    // the listing rows this upload wrote, same shape as
    // scripts/seed-vehicles-from-fleet.ts. A plate already in `vehicles`
    // under another spacing or case is left alone.
    const createdResult = await new sql.Request(tx).query(`
      INSERT INTO vehicles (id, vehicle_number, model, vehicle_type, customer_name, cce_owner, backup_owner, fleet_source, created_at, updated_at)
      SELECT LOWER(CONVERT(varchar(36), NEWID())),
             LEFT(LTRIM(RTRIM(f.vehicle_no)), 50),
             LEFT(COALESCE(NULLIF(LTRIM(RTRIM(f.model)), ''), 'Unknown'), 255),
             LEFT(NULLIF(LTRIM(RTRIM(f.vehicle_type)), ''), 50),
             LEFT(NULLIF(LTRIM(RTRIM(f.customer_name)), ''), 255),
             LEFT(NULLIF(LTRIM(RTRIM(f.cce_customer)), ''), 255),
             LEFT(NULLIF(LTRIM(RTRIM(f.backup_cce)), ''), 255),
             'fleet_listing', GETDATE(), GETDATE()
      FROM fc_fleet_listing f
      INNER JOIN #fleet_upload src ON f.id = src.vehicle_no COLLATE DATABASE_DEFAULT
      WHERE NULLIF(LTRIM(RTRIM(f.vehicle_no)), '') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM vehicles v WHERE UPPER(REPLACE(v.vehicle_number, ' ', ''))
              = UPPER(REPLACE(LTRIM(RTRIM(f.vehicle_no)), ' ', '')) COLLATE DATABASE_DEFAULT);
      SELECT @@ROWCOUNT AS n;
    `);
    syncedVehicles += (createdResult.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;

    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => {});
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[fleet-upload-import] bulk commit failed:', msg);
    return {
      created: 0,
      updated: 0,
      skipped: skipped + records.length,
      errors: [...errors, `Bulk commit failed — no rows were written: ${msg}`],
      syncedVehicles: 0,
      normalizedNames,
      keptManualServicing: [],
      unparsedDateCount,
      unparsedDates,
    };
  }

  return {
    created, updated, skipped, errors, syncedVehicles, normalizedNames, keptManualServicing,
    unparsedDateCount, unparsedDates,
  };
}

// ── Template ─────────────────────────────────────────────────────────────────

/**
 * Build an .xlsx template buffer with a single header row of the importable
 * field labels, so users start from a correctly-shaped sheet.
 */
export async function buildTemplateBuffer(): Promise<Buffer> {
  const headerRow = TARGET_FIELDS.map((f) => f.label);
  return writeWorkbook([{ name: 'Fleet', rows: [headerRow] }]);
}
