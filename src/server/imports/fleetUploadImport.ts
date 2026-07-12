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
 * already implemented in PATCH /api/fleet.
 *
 * Stateless: the preview and commit routes both re-parse the uploaded buffer;
 * the client re-sends the file plus the confirmed mapping on commit.
 */

import * as XLSX from 'xlsx';
import { getPool, sql } from '@/lib/db';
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

// ── Field coercion helpers (ported from fleetListingImport.ts) ─────────────

function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  return str;
}

function toIsoDate(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return v.toISOString().slice(0, 10);
  }
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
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

function coerce(type: TargetFieldType, value: unknown): string | null {
  switch (type) {
    case 'date':
      return toIsoDate(value);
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
  vehicle_type: ['vehicletype', 'type', 'typeofvehicle', 'vehiclecategory', 'category', 'class'],
  workshop: ['workshop', 'contractworkshop', 'workshopname', 'servicecentre', 'servicecenter'],
  salesman: ['salesman', 'salesperson', 'sales', 'salesrep', 'accountmanager'],
  cce_customer: ['ccecustomer', 'cce', 'cceowner', 'cceofficer', 'customercoordinator', 'coordinator'],
  backup_cce: ['backupcce', 'backupccecustomer', 'backupcceowner', 'secondarycce', 'backupcoordinator', 'backupowner'],
  reg_date: ['regdate', 'registrationdate', 'dateregistered', 'firstregdate', 'dateofregistration'],
  reg_year: ['regyear', 'registrationyear', 'yearofregistration', 'yearmfg', 'manufactureyear', 'yearmade', 'year'],
  contract_start_date: ['contractstartdate', 'contractstart', 'startdate', 'leasestart', 'leasestartdate', 'rentalstart'],
  contract_end_date: ['contractenddate', 'contractend', 'enddate', 'leaseend', 'leaseenddate', 'rentalend', 'contractexpiry'],
  coe_end: ['coeend', 'coe', 'coeexpiry', 'coeexpirydate', 'coeenddate', 'coeexpiration'],
  lta_open_date: ['ltaopendate', 'ltaopen', 'ltastartdate', 'lastinspectiondate', 'lastinspectdate', 'lastinspection'],
  lta_due_date: ['ltaduedate', 'ltadue', 'ltadeadline', 'nextinspectiondate', 'nextinspectdate', 'inspectiondue'],
  next_servicing_date: ['nextservicingdate', 'nextservice', 'nextservicedate', 'nextservicing', 'servicedue', 'servicingdue', 'nextservicedue'],
  with_car_track: ['withcartrack', 'cartrack', 'gps', 'gpsbox', 'gpsinstalled', 'tracker', 'obu', 'hasgps', 'withgps'],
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

/** Resolve a single header to a target key (or null when no confident match). */
function matchHeader(header: string): string | null {
  const norm = normalizeHeader(header);
  if (!norm) return null;

  // 1. Exact normalized match against synonyms / labels / keys.
  if (SYNONYM_TO_KEY[norm]) return SYNONYM_TO_KEY[norm];

  // 2. Substring containment, longest synonym first to avoid greedy mis-hits
  //    (e.g. "backup cce" must beat "cce"). Skip very short synonyms (<3 chars).
  const candidates = Object.keys(SYNONYM_TO_KEY)
    .filter((syn) => syn.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const syn of candidates) {
    if (norm === syn || norm.includes(syn) || syn.includes(norm)) {
      return SYNONYM_TO_KEY[syn];
    }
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
 * returned as objects keyed by header (xlsx default object mode, defval:null).
 */
export function parseWorkbook(buffer: Buffer): ParsedWorkbook {
  const wb = XLSX.read(buffer, { cellDates: true });
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return { headers: [], rows: [] };
  }

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: null,
      raw: false,
      dateNF: 'yyyy-mm-dd',
    });
    if (rows.length === 0) continue;

    // Header order from the sheet's first row (object keys can reorder).
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });
    const headerRow = (aoa[0] ?? []) as unknown[];
    const headers = headerRow
      .map((h) => (h === null || h === undefined ? '' : String(h).trim()))
      .filter((h) => h.length > 0);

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
  const { headers, rows } = parseWorkbook(buffer);
  const suggestedMapping = suggestMapping(headers);

  // Headers the suggested mapping routes to vehicle_no.
  const vehicleNoHeaders = Object.entries(suggestedMapping)
    .filter(([, key]) => key === 'vehicle_no')
    .map(([header]) => header);

  // Collect distinct vehicle_no values to classify new vs. update.
  const plates: string[] = [];
  const seen = new Set<string>();
  if (vehicleNoHeaders.length > 0) {
    for (const row of rows) {
      const plate = extractVehicleNo(row, vehicleNoHeaders);
      if (plate && !seen.has(plate.toUpperCase())) {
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

  const { rows } = parseWorkbook(buffer);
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
    };
  }

  const pool = await getPool();
  const normalizers = await loadNormalizers();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let syncedVehicles = 0;
  let normalizedNames = 0;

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

    // Build the coerced target record from the confirmed mapping.
    const record: Record<string, string | null> = {};
    for (const { header, key } of pairs) {
      record[key] = coerce(TARGET_TYPE_BY_KEY[key], row[header]);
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

    try {
      const action = await upsertRow(pool, plate, record, pairs);
      if (action === 'INSERT') created++;
      else updated++;

      const synced = await syncVehicle(pool, plate, record, pairs);
      if (synced) syncedVehicles++;
    } catch (e) {
      skipped++;
      const msg = e instanceof Error ? e.message : String(e);
      if (errors.length < MAX_ROW_ERRORS) {
        errors.push(`Row ${rowNum} (${plate}): ${msg}`);
      }
      console.error('[fleet-upload-import] row failed:', `${plate}: ${msg}`);
    }
  }

  return { created, updated, skipped, errors, syncedVehicles, normalizedNames };
}

/**
 * UPSERT one row into fc_fleet_listing keyed by id=vehicle_no. Only the mapped
 * columns are written; unmapped columns are left untouched on update. NEVER
 * deletes. Returns 'INSERT' or 'UPDATE'.
 */
async function upsertRow(
  pool: Awaited<ReturnType<typeof getPool>>,
  plate: string,
  record: Record<string, string | null>,
  pairs: Array<{ header: string; key: string }>,
): Promise<'INSERT' | 'UPDATE'> {
  // Columns being written (vehicle_no always present).
  const cols = new Set<string>(['vehicle_no']);
  for (const { key } of pairs) cols.add(key);
  const writeCols = Array.from(cols);

  const req = pool.request();
  req.input('id', sql.NVarChar(100), plate);
  for (const col of writeCols) {
    const meta = COLUMN_SQL[col] ?? { length: 500 };
    req.input(col, sql.NVarChar(meta.length), record[col] ?? null);
  }

  const updateAssignments = writeCols
    .map((col) => `${col} = @${col}`)
    .concat('updated_at = SYSUTCDATETIME()')
    .join(',\n            ');

  const insertCols = ['id', ...writeCols, 'created_at', 'updated_at'];
  const insertVals = ['@id', ...writeCols.map((c) => `@${c}`), 'SYSUTCDATETIME()', 'SYSUTCDATETIME()'];

  const result = await req.query(`
    MERGE fc_fleet_listing AS t
    USING (VALUES (@id)) AS src(id) ON t.id = src.id
    WHEN MATCHED THEN UPDATE SET
            ${updateAssignments}
    WHEN NOT MATCHED THEN
      INSERT (${insertCols.join(', ')})
      VALUES (${insertVals.join(', ')})
    OUTPUT $action AS action;
  `);

  const action = result.recordset[0]?.action as string | undefined;
  return action === 'INSERT' ? 'INSERT' : 'UPDATE';
}

/**
 * Best-effort sync of shared fields to the `vehicles` master. Only the mapped
 * columns that exist on vehicles are written. No-op when no shared columns are
 * mapped or the vehicles row doesn't exist. Returns true when a row was updated.
 */
async function syncVehicle(
  pool: Awaited<ReturnType<typeof getPool>>,
  plate: string,
  record: Record<string, string | null>,
  pairs: Array<{ header: string; key: string }>,
): Promise<boolean> {
  const mappedKeys = new Set(pairs.map((p) => p.key));
  const setClauses: string[] = [];
  const req = pool.request();
  let vi = 0;
  for (const [fleetKey, vehicleCol] of Object.entries(VEHICLE_SYNC_COLS)) {
    if (!mappedKeys.has(fleetKey)) continue;
    const p = `v${vi++}`;
    setClauses.push(`${vehicleCol} = @${p}`);
    req.input(p, sql.NVarChar(500), record[fleetKey] ?? null);
  }
  if (setClauses.length === 0) return false;

  req.input('vehicleNo', sql.NVarChar(50), plate);
  const result = await req.query(
    `UPDATE vehicles SET ${setClauses.join(', ')}, updated_at = GETDATE() WHERE vehicle_number = @vehicleNo`,
  );
  return ((result.rowsAffected?.[0] as number | undefined) ?? 0) > 0;
}

// ── Template ─────────────────────────────────────────────────────────────────

/**
 * Build an .xlsx template buffer with a single header row of the importable
 * field labels, so users start from a correctly-shaped sheet.
 */
export function buildTemplateBuffer(): Buffer {
  const headerRow = TARGET_FIELDS.map((f) => f.label);
  const ws = XLSX.utils.aoa_to_sheet([headerRow]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Fleet');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
