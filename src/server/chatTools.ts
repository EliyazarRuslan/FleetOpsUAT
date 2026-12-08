import type Anthropic from '@anthropic-ai/sdk';
import { getReadPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import {
  findSensitiveTable,
  resetSensitiveTableCache,
  sensitiveTables,
  STATIC_SENSITIVE_TABLES,
} from '@/server/assistantSensitiveTables';
import { DRAFT_JOBS_TOOL, runDraftJobsTool, type ChatToolContext } from '@/server/aiJobs/draftJobsTool';

export type { ChatToolContext };

/**
 * Read-only tools for the FleetOps assistant (/api/chat). Every tool queries
 * the read pool or Prisma with hard row caps — no mutations, no PII beyond
 * what the dashboard already shows any authenticated user.
 */

export const CHAT_TOOLS: Anthropic.Tool[] = [
  {
    name: 'get_detailing_jobs',
    description:
      'Command Center detailing/job schedule for one date (YYYY-MM-DD). Returns open (non-completed) jobs with time slot, vehicle, scope, PIC, status, company. Use for questions about today/tomorrow jobs, slots, workload.',
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD (Asia/Singapore)' } },
      required: ['date'],
    },
  },
  {
    name: 'get_open_breakdowns',
    description:
      'Open breakdown/accident recovery cases: status, severity, urgency (URGENT / NON_URGENT), vehicle, location, tow, appointment time. Use for urgent-job, breakdown, or recovery questions.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_fleet_summary',
    description:
      'Fleet utilization snapshot: total vehicles, with customers, replacement vehicles out, short-term rentals out, reserved. Use for utilization/fleet-size questions.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'lookup_vehicle',
    description:
      'Everything known about one vehicle plate: fleet listing (customer, model, workshop), replacement-pool status, latest detailing job, open breakdown case.',
    input_schema: {
      type: 'object',
      properties: { plate: { type: 'string', description: 'Vehicle registration number' } },
      required: ['plate'],
    },
  },
  DRAFT_JOBS_TOOL,
  {
    name: 'list_tables',
    description:
      'List every table in the FleetOps database. Use this first when the fast-path tools above cannot answer (e.g. searching by staff name, accidents, rentals, bills, intakes), then describe_table, then query_database.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'describe_table',
    description: 'Column names and types for one FleetOps table.',
    input_schema: {
      type: 'object',
      properties: { table: { type: 'string', description: 'Table name, e.g. fc_fleet_listing' } },
      required: ['table'],
    },
  },
  {
    name: 'query_database',
    description:
      'Run a read-only SQL SELECT against the FleetOps database (SQL Server T-SQL). Single SELECT statement only; results capped at 100 rows — use TOP, WHERE and aggregates to keep results small. Credential and security columns are blocked. Use LIKE for name searches (names vary in casing/spacing).',
    input_schema: {
      type: 'object',
      properties: { sql: { type: 'string', description: 'One T-SQL SELECT statement' } },
      required: ['sql'],
    },
  },
];

/* Kill switch for the model-driven SQL tools (list_tables / describe_table /
 * query_database). FLEETOPS_ASSISTANT_SQL_TOOL = on | off; unset means on.
 * Any other value fails closed (off). The fast-path tools are unaffected. */
const SQL_TOOL_ENV = 'FLEETOPS_ASSISTANT_SQL_TOOL';
const SQL_TOOL_NAMES = new Set(['list_tables', 'describe_table', 'query_database']);
const SQL_TOOLS_DISABLED =
  'Database exploration tools are disabled by administrator. Answer with the fast-path tools only, or say the data is not available.';
let warnedBadSqlToolValue = false;

export function assistantSqlToolEnabled(): boolean {
  const raw = (process.env[SQL_TOOL_ENV] ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'on') return true;
  if (raw === 'off') return false;
  if (!warnedBadSqlToolValue) {
    warnedBadSqlToolValue = true;
    console.warn(`[chat tool] ${SQL_TOOL_ENV} must be "on" or "off"; treating it as off.`);
  }
  return false;
}

/** The tools to offer the model right now (SQL tools omitted when switched off). */
export function availableChatTools(): Anthropic.Tool[] {
  return assistantSqlToolEnabled() ? CHAT_TOOLS : CHAT_TOOLS.filter((t) => !SQL_TOOL_NAMES.has(t.name));
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getDetailingJobs(date: string): Promise<unknown> {
  if (!DATE_RE.test(date)) return { error: 'date must be YYYY-MM-DD' };
  const pool = await getReadPool();
  const result = await pool.request()
    .input('date', sql.VarChar(10), date)
    .query(`
      SELECT TOP 60 time_slot, vehicle_number, company, username, job_scope, job_pic,
             status, task_status, job_time, replacement_vehicle
      FROM fc_detailing_jobs
      WHERE job_date = @date AND (status IS NULL OR status <> 'COMPLETED')
      ORDER BY CASE time_slot WHEN '0930' THEN 1 WHEN '1130' THEN 2 WHEN '1330' THEN 3 WHEN 'OPEN_RENTAL' THEN 4 WHEN 'CLOSE_RENTAL' THEN 4 WHEN 'SAFEKEEPING' THEN 4 WHEN 'RETURNS' THEN 4 WHEN 'WAITLIST' THEN 5 ELSE 6 END
    `);
  return { date, count: result.recordset.length, jobs: result.recordset };
}

async function getOpenBreakdowns(): Promise<unknown> {
  const cases = await db.breakdownCase.findMany({
    where: { status: { notIn: ['CLOSED', 'RESOLVED', 'CANCELLED'] } },
    orderBy: { reportedAt: 'desc' },
    take: 30,
    select: {
      status: true, severity: true, urgency: true, summary: true, location: true,
      towRequired: true, workshopName: true, reportedAt: true, appointmentAt: true,
      incidentType: true, recoveryStatus: true,
      vehicle: { select: { vehicleNumber: true } },
    },
  });
  return {
    count: cases.length,
    cases: cases.map((c) => ({ ...c, vehicle: c.vehicle?.vehicleNumber ?? null })),
  };
}

async function getFleetSummary(): Promise<unknown> {
  const pool = await getReadPool();
  const [fleet, out] = await Promise.all([
    pool.request().query(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN customer_name IS NOT NULL AND customer_name <> '' AND UPPER(customer_name) <> 'IDLE' THEN 1 ELSE 0 END) AS withCustomers
      FROM fc_fleet_listing
    `),
    pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM fc_replacement_events WHERE released_at IS NULL) AS replacementOut,
        (SELECT COUNT(*) FROM fc_replacement_pool WHERE status = 'Short Term') AS shortTermOut,
        (SELECT COUNT(*) FROM fc_replacement_pool WHERE status IN ('Reserved For Replacement','Reserved For Short Term')) AS reserved
    `),
  ]);
  const f = fleet.recordset[0] ?? {};
  return { ...f, ...(out.recordset[0] ?? {}), note: 'withCustomers from nightly Maximo mirror' };
}

async function lookupVehicle(plateRaw: string): Promise<unknown> {
  const plate = plateRaw.trim().toUpperCase().slice(0, 20);
  if (!plate) return { error: 'plate required' };
  const pool = await getReadPool();
  const [listing, poolRow, job, bd] = await Promise.all([
    pool.request().input('p', sql.NVarChar(50), plate).query(
      'SELECT TOP 1 vehicle_no, customer_name, model, workshop, contract_end_date FROM fc_fleet_listing WHERE UPPER(vehicle_no) = @p',
    ),
    pool.request().input('p', sql.NVarChar(50), plate).query(
      'SELECT TOP 1 status, replacement_for, allocation, car_park_location FROM fc_replacement_pool WHERE UPPER(vehicle) = @p',
    ),
    pool.request().input('p', sql.NVarChar(50), plate).query(
      'SELECT TOP 1 job_date, time_slot, status, job_scope, job_pic FROM fc_detailing_jobs WHERE UPPER(vehicle_number) = @p ORDER BY job_date DESC',
    ),
    db.breakdownCase.findFirst({
      where: { vehicle: { vehicleNumber: plate }, status: { notIn: ['CLOSED', 'RESOLVED', 'CANCELLED'] } },
      select: { status: true, severity: true, urgency: true, summary: true, reportedAt: true },
    }),
  ]);
  return {
    plate,
    fleetListing: listing.recordset[0] ?? null,
    replacementPool: poolRow.recordset[0] ?? null,
    latestDetailingJob: job.recordset[0] ?? null,
    openBreakdown: bd,
  };
}

export { STATIC_SENSITIVE_TABLES, resetSensitiveTableCache };

// Tables the assistant must never see or query (encrypted provider credentials + AI config).
export const AI_TOOL_DENIED_TABLES = ['fc_ai_providers', 'fc_ai_provider_assignments', 'fc_ai_settings_meta'] as const;
// Substring match: catches [brackets], dbo./schema prefixes, quotes, aliases and any case.
const DENIED_TABLE_SQL = /fc_ai_provider|fc_ai_settings_meta/i;
const TABLE_UNAVAILABLE = 'This table is not available to the assistant';

async function listTables(): Promise<unknown> {
  // Independent: the deny-list only filters the listing after both resolve, and
  // sensitiveTables() never rejects (it falls back to the static list).
  const [denied, pool] = await Promise.all([sensitiveTables(), getReadPool()]);
  const result = await pool.request().query(`
    SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_TYPE = 'BASE TABLE'
    ORDER BY TABLE_NAME
  `);
  return {
    tables: result.recordset
      .map((r: { TABLE_NAME: string }) => r.TABLE_NAME)
      .filter((name: string) => !denied.has(name.toLowerCase()) && !DENIED_TABLE_SQL.test(name)),
  };
}

const IDENT_RE = /^[A-Za-z0-9_]{1,128}$/;

// SQL Server collations can ignore or width-fold characters (fullwidth letters,
// zero-width/ignorable code points, NUL), so `[fc_ai_ｐroviders]` may resolve to
// the real table. Only printable ASCII (plus tab/CR/LF) is accepted ANYWHERE in
// the SQL — including inside literals, because a quote inside a bracketed
// identifier (`[a']`) makes literal detection unreliable.
const NON_ASCII_SQL = /[^\x09\x0A\x0D\x20-\x7E]/;
const NON_ASCII_ERROR =
  'Query contains non-ASCII or unsupported characters — use plain ASCII everywhere; if a non-ASCII character is truly needed in a value, build it with NCHAR() and its code point, e.g. NCHAR(26446)';

async function describeTable(table: string): Promise<unknown> {
  if (NON_ASCII_SQL.test(table)) return { error: 'Table name contains non-ASCII characters — use the plain ASCII name' };
  if (!IDENT_RE.test(table)) return { error: 'Invalid table name' };
  if (DENIED_TABLE_SQL.test(table)) return { error: 'Table not available' };
  if (findSensitiveTable(table, await sensitiveTables())) return { error: TABLE_UNAVAILABLE };
  const pool = await getReadPool();
  const result = await pool.request()
    .input('t', sql.NVarChar(128), table)
    .query(`
      SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = @t
      ORDER BY ORDINAL_POSITION
    `);
  if (result.recordset.length === 0) return { error: `Table not found: ${table}` };
  return {
    table,
    columns: result.recordset.map((c: { COLUMN_NAME: string; DATA_TYPE: string; IS_NULLABLE: string }) =>
      `${c.COLUMN_NAME} ${c.DATA_TYPE}${c.IS_NULLABLE === 'YES' ? ' null' : ''}`),
  };
}

// Defense in depth on top of the read-only pool user: single SELECT statement
// only, no mutation/exec keywords, and no credential/secret columns.
// SELECT … INTO is blocked: it creates a table. FOR JSON / FOR XML / OPENJSON /
// OPENXML are blocked: they wrap whole rows into one cell, which defeats the
// column-name result filter below.
const FORBIDDEN_SQL = /\b(insert|update|delete|drop|alter|create|truncate|merge|grant|revoke|exec|execute|openrowset|opendatasource|openquery|openxml|openjson|backup|restore|shutdown|dbcc|bulk|into)\b|\bfor\s+(json|xml)\b|\bxp_|\bsp_(?!helptext)/i;
// Catalog / DMV / metadata functions are blocked too: e.g. the statistics
// histogram (sys.dm_db_stats_histogram + OBJECT_ID('…'+'…')) leaks indexed
// values of denied tables without naming them. INFORMATION_SCHEMA stays allowed.
const METADATA_SQL = /\bsys\b\s*\.|\[sys\]|"sys"|\bdm_\w+|\bfn_\w+|\bobject_(id|name|schema_name|definition)\b|\bstats(_date)?\b|\bdb_(name|id)\b|\bcol_(name|length)\b|\bindex_col\b|\bindexproperty\b|\bobjectproperty(ex)?\b|\bcolumnproperty\b|\btypeproperty\b/i;
const SENSITIVE_SQL = /(password|pin_hash|token|secret|jwt|api_key|client_secret|ciphertext|key_hint|key_kid)/i;
const MAX_QUERY_ROWS = 100;

const QUOTED_IDENTIFIER_RE = /\[[^\]]*\]|"[^"]*"/g;

function hasControlCharInIdentifier(text: string): boolean {
  return (text.match(QUOTED_IDENTIFIER_RE) ?? []).some((ident) => /[\x00-\x1F\x7F]/.test(ident));
}

function compactIdentifiers(text: string): string {
  return text.replace(QUOTED_IDENTIFIER_RE, (ident) => ident.replace(/[\s\x00-\x1F\x7F]/g, ''));
}

async function queryDatabase(rawSql: string): Promise<unknown> {
  // Strip comments so keywords can't hide inside them, then normalise.
  const cleaned = rawSql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim().replace(/;+\s*$/, '');
  if (!cleaned) return { error: 'Empty query' };
  if (cleaned.includes(';')) return { error: 'One statement only' };
  if (!/^select\b/i.test(cleaned)) return { error: 'SELECT statements only' };
  if (NON_ASCII_SQL.test(cleaned)) return { error: NON_ASCII_ERROR };
  if (FORBIDDEN_SQL.test(cleaned)) return { error: 'Query contains a forbidden keyword — read-only SELECTs only' };
  if (METADATA_SQL.test(cleaned)) return { error: 'System catalog, statistics and metadata functions are blocked — use list_tables / describe_table' };
  if (hasControlCharInIdentifier(cleaned)) return { error: 'Tabs or line breaks inside [bracketed] or "quoted" identifiers are not allowed' };
  // Checked on `cleaned` — the exact text that runs — so comment-split names collapse first.
  if (DENIED_TABLE_SQL.test(cleaned)) return { error: TABLE_UNAVAILABLE };
  // Table-level deny: positional renaming (`t(a,b,c)`) defeats any column filter.
  // Static names first (no DB round trip), then the cached dynamic lookup.
  if (findSensitiveTable(cleaned, new Set<string>(STATIC_SENSITIVE_TABLES))) return { error: TABLE_UNAVAILABLE };
  if (SENSITIVE_SQL.test(cleaned)) return { error: 'Credential/security columns are blocked' };
  if (findSensitiveTable(cleaned, await sensitiveTables())) return { error: TABLE_UNAVAILABLE };
  // Second pass with whitespace/control characters removed inside identifiers,
  // so `[mobile_ users]`-style tricks cannot dodge the name match.
  const compact = compactIdentifiers(cleaned);
  if (DENIED_TABLE_SQL.test(compact) || findSensitiveTable(compact, await sensitiveTables())) {
    return { error: TABLE_UNAVAILABLE };
  }

  const pool = await getReadPool();
  const result = await pool.request().query(cleaned);
  const rows = (result.recordset ?? []) as Record<string, unknown>[];
  const { rows: safeRows, droppedColumns } = filterSensitiveResult(rows.slice(0, MAX_QUERY_ROWS));
  return {
    rowCount: rows.length,
    truncated: rows.length > MAX_QUERY_ROWS,
    rows: safeRows,
    ...(droppedColumns.length > 0
      ? { droppedColumns, note: 'Credential/security columns were removed from the result.' }
      : {}),
  };
}

// Result-side filter: `SELECT *` (or a view/synonym) can return secret columns
// the text checks above never see. Applies to every table, including
// pre-existing ones (mobile_users.password_hash, runner tokens, …).
const SENSITIVE_COLUMN_RE = /(password|pass_?hash|pin_?hash|secret|token|ciphertext|key_?hint|key_?kid|api_?key|jwt)/i;
// Unanchored backstop: a sealed blob or bcrypt hash anywhere in a cell redacts the whole cell.
const SEALED_BLOB_RE = /v1:[0-9a-f]{8}:/;
const BCRYPT_RE = /\$2[aby]\$\d\d\$/;

/** True when `otp` is a whole word in snake_case / camelCase / PascalCase names. */
function hasOtpToken(column: string): boolean {
  return column
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .includes('otp');
}

function isSensitiveColumn(column: string): boolean {
  return SENSITIVE_COLUMN_RE.test(column) || hasOtpToken(column);
}

function redactCell(value: unknown): unknown {
  return typeof value === 'string' && (SEALED_BLOB_RE.test(value) || BCRYPT_RE.test(value)) ? '[redacted]' : value;
}

function filterSensitiveResult(rows: Record<string, unknown>[]): { rows: Record<string, unknown>[]; droppedColumns: string[] } {
  const dropped = new Set<string>();
  const safe = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [column, value] of Object.entries(row)) {
      if (isSensitiveColumn(column)) dropped.add(column);
      else out[column] = redactCell(value);
    }
    return out;
  });
  return { rows: safe, droppedColumns: [...dropped] };
}

export async function runChatTool(name: string, input: Record<string, unknown>, ctx?: ChatToolContext): Promise<string> {
  try {
    if (SQL_TOOL_NAMES.has(name) && !assistantSqlToolEnabled()) {
      return JSON.stringify({ error: SQL_TOOLS_DISABLED });
    }
    let result: unknown;
    switch (name) {
      case 'get_detailing_jobs':
        result = await getDetailingJobs(String(input.date ?? ''));
        break;
      case 'get_open_breakdowns':
        result = await getOpenBreakdowns();
        break;
      case 'get_fleet_summary':
        result = await getFleetSummary();
        break;
      case 'lookup_vehicle':
        result = await lookupVehicle(String(input.plate ?? ''));
        break;
      case 'draft_jobs':
        result = await runDraftJobsTool(input, ctx);
        break;
      case 'list_tables':
        result = await listTables();
        break;
      case 'describe_table':
        result = await describeTable(String(input.table ?? ''));
        break;
      case 'query_database':
        result = await queryDatabase(String(input.sql ?? ''));
        break;
      default:
        result = { error: `Unknown tool: ${name}` };
    }
    const json = JSON.stringify(result);
    // Token guard — a wide 100-row result can be huge; the model should
    // narrow its SELECT list instead of paging through megabytes.
    if (json.length > 15_000) {
      return `${json.slice(0, 15_000)}…" , "note": "TRUNCATED — result too large; select fewer columns or add WHERE/TOP"}`;
    }
    return json;
  } catch (err) {
    console.error(`[chat tool] ${name} failed:`, err);
    return JSON.stringify({ error: 'Tool query failed — data may be temporarily unavailable.' });
  }
}
