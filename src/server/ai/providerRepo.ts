/**
 * Repository for fc_ai_providers / fc_ai_provider_assignments /
 * fc_ai_settings_meta. All SQL for AI provider settings lives here.
 *
 * Pools follow the protected rule: reads via getReadPool() (ReadUser),
 * mutations via getPool() (WriteUser). Ciphertext is only selected by the
 * two functions that need it (getProvider, loadAssignedRows); it is useless
 * without FLEETOPS_AI_SECRETS_KEY. The assistant's generic DB tools are kept
 * away from these tables by the deny-list in src/server/chatTools.ts.
 *
 * Every mutation is one `SET XACT_ABORT ON; BEGIN TRAN … COMMIT` batch that
 * also bumps fc_ai_settings_meta.config_version, so every process (PM2 web +
 * IIS) sees the change within one resolver version-check interval. Guards
 * live in the statements so the database enforces each rule under races.
 */
import { getPool, getReadPool, sql } from '@/lib/db';
import type { AiProviderType, AiUsage, TokenParam, ToolReasoningEffort } from './types';
import { AI_USAGES } from './types';

export class AiTablesMissingError extends Error {
  constructor() {
    super('AI provider tables missing — run scripts/add-ai-providers.ts');
    this.name = 'AiTablesMissingError';
  }
}

export class DuplicateProviderNameError extends Error {
  constructor() {
    super('A provider with this name already exists.');
    this.name = 'DuplicateProviderNameError';
  }
}

export interface ProviderListRow {
  id: string;
  name: string;
  provider_type: AiProviderType;
  endpoint: string;
  model_id: string;
  display_alias: string | null;
  key_hint: string;
  key_kid: string;
  supports_tools: boolean;
  supports_streaming: boolean;
  token_param: TokenParam;
  tool_reasoning_effort: ToolReasoningEffort;
  last_tested_at: Date | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
  last_test_latency_ms: number | null;
  updated_at: Date;
  updated_by: string | null;
  row_ver: Buffer;
}

export interface ProviderRow extends ProviderListRow {
  key_ciphertext: string;
}

export interface ProviderCapabilities {
  supportsTools: boolean;
  supportsStreaming: boolean;
  tokenParam: TokenParam;
  toolReasoningEffort: ToolReasoningEffort;
}

export interface TestOutcome {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export interface ProviderRecord {
  name: string;
  type: AiProviderType;
  endpoint: string;
  modelId: string;
  displayAlias: string | null;
  keyCiphertext: string;
  keyHint: string;
  keyKid: string;
  capabilities: ProviderCapabilities;
  test: TestOutcome;
}

export interface NewProviderRecord extends ProviderRecord {
  id: string;
}

const COLUMN_NAMES = [
  'name', 'provider_type', 'endpoint', 'model_id', 'display_alias', 'key_hint', 'key_kid',
  'supports_tools', 'supports_streaming', 'token_param', 'tool_reasoning_effort', 'last_tested_at',
  'last_test_ok', 'last_test_message', 'last_test_latency_ms', 'updated_at', 'updated_by', 'row_ver',
] as const;

/** Column list from constants only; `p` is an optional table alias. */
function listColumns(alias = ''): string {
  const pre = alias ? `${alias}.` : '';
  return [`CONVERT(NVARCHAR(36), ${pre}id) AS id`, ...COLUMN_NAMES.map((c) => `${pre}${c}`)].join(', ');
}

const LIST_COLUMNS = listColumns();

const BUMP_VERSION = `
  UPDATE fc_ai_settings_meta SET config_version = config_version + 1, updated_at = GETDATE() WHERE id = 1;`;

interface SqlErrorLike {
  number?: number;
  message?: string;
  originalError?: { info?: { number?: number } };
}

function sqlErrorNumber(err: unknown): number | undefined {
  const e = err as SqlErrorLike | null;
  return e?.number ?? e?.originalError?.info?.number;
}

/** Maps SQL 208 on fc_ai_* to AiTablesMissingError and 2601/2627 to a duplicate name. */
export function mapSqlError(err: unknown): unknown {
  const num = sqlErrorNumber(err);
  const message = err instanceof Error ? err.message : String((err as SqlErrorLike | null)?.message ?? err);
  if ((num === 208 || /invalid object name/i.test(message)) && /fc_ai_/i.test(message)) return new AiTablesMissingError();
  if (num === 2601 || num === 2627) return new DuplicateProviderNameError();
  return err;
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw mapSqlError(err);
  }
}

function normaliseRow<T extends ProviderListRow>(row: T): T {
  return {
    ...row,
    id: String(row.id).toLowerCase(),
    supports_tools: Boolean(row.supports_tools),
    supports_streaming: Boolean(row.supports_streaming),
    last_test_ok: row.last_test_ok === null || row.last_test_ok === undefined ? null : Boolean(row.last_test_ok),
  };
}

export async function listProviders(): Promise<ProviderListRow[]> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request().query(`SELECT TOP (200) ${LIST_COLUMNS} FROM fc_ai_providers ORDER BY name`);
    return (r.recordset as ProviderListRow[]).map(normaliseRow);
  });
}

export async function getProvider(id: string): Promise<ProviderRow | null> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .query(`SELECT ${LIST_COLUMNS}, key_ciphertext FROM fc_ai_providers WHERE id = @id`);
    const row = (r.recordset as ProviderRow[])[0];
    return row ? normaliseRow(row) : null;
  });
}

export async function providerNameTaken(name: string, excludeId: string | null): Promise<boolean> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request()
      .input('name', sql.NVarChar(100), name)
      .input('id', sql.UniqueIdentifier, excludeId)
      .query(`SELECT TOP (1) 1 AS taken FROM fc_ai_providers WHERE name = @name AND (@id IS NULL OR id <> @id)`);
    return r.recordset.length > 0;
  });
}

function isUsage(v: unknown): v is AiUsage {
  return typeof v === 'string' && (AI_USAGES as readonly string[]).includes(v);
}

export async function listAssignments(): Promise<Map<AiUsage, string>> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request().query(
      'SELECT usage, CONVERT(NVARCHAR(36), provider_id) AS provider_id FROM fc_ai_provider_assignments',
    );
    const map = new Map<AiUsage, string>();
    for (const row of r.recordset as { usage: string; provider_id: string }[]) {
      if (isUsage(row.usage)) map.set(row.usage, row.provider_id.toLowerCase());
    }
    return map;
  });
}

function toBigInt(v: unknown): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' || typeof v === 'string') return BigInt(v);
  return BigInt(0);
}

export async function readConfigVersion(): Promise<bigint> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request().query('SELECT config_version FROM fc_ai_settings_meta WHERE id = 1');
    return toBigInt(r.recordset[0]?.config_version);
  });
}

export type AssignedRow = ProviderRow & { usage: AiUsage };

/** Version first, then rows: a write in between only causes one extra reload. */
export async function loadAssignedRows(): Promise<{ version: bigint; rows: AssignedRow[] }> {
  return guard(async () => {
    const pool = await getReadPool();
    const r = await pool.request().query(`
      SELECT config_version FROM fc_ai_settings_meta WHERE id = 1;
      SELECT a.usage, ${listColumns('p')}, p.key_ciphertext
      FROM fc_ai_provider_assignments a
      JOIN fc_ai_providers p ON p.id = a.provider_id;
    `);
    const sets = r.recordsets as unknown as Record<string, unknown>[][];
    const version = toBigInt(sets[0]?.[0]?.config_version);
    const rows = ((sets[1] ?? []) as unknown as AssignedRow[])
      .filter((row) => isUsage(row.usage))
      .map(normaliseRow);
    return { version, rows };
  });
}

function bindRecord(req: sql.Request, rec: ProviderRecord, actor: string): sql.Request {
  return req
    .input('name', sql.NVarChar(100), rec.name)
    .input('type', sql.NVarChar(30), rec.type)
    .input('endpoint', sql.NVarChar(400), rec.endpoint)
    .input('model', sql.NVarChar(200), rec.modelId)
    .input('alias', sql.NVarChar(100), rec.displayAlias)
    .input('ct', sql.NVarChar(1200), rec.keyCiphertext)
    .input('hint', sql.NVarChar(16), rec.keyHint)
    .input('kid', sql.NVarChar(16), rec.keyKid)
    .input('tools', sql.Bit, rec.capabilities.supportsTools ? 1 : 0)
    .input('stream', sql.Bit, rec.capabilities.supportsStreaming ? 1 : 0)
    .input('tokparam', sql.NVarChar(32), rec.capabilities.tokenParam)
    .input('effort', sql.NVarChar(16), rec.capabilities.toolReasoningEffort)
    .input('testok', sql.Bit, rec.test.ok ? 1 : 0)
    .input('testmsg', sql.NVarChar(300), rec.test.message.slice(0, 300))
    .input('latency', sql.Int, Math.max(0, Math.round(rec.test.latencyMs)))
    .input('actor', sql.NVarChar(200), actor);
}

export async function insertProvider(rec: NewProviderRecord, actor: string): Promise<void> {
  return guard(async () => {
    const pool = await getPool();
    await bindRecord(pool.request(), rec, actor)
      .input('id', sql.UniqueIdentifier, rec.id)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
          INSERT INTO fc_ai_providers (
            id, name, provider_type, endpoint, model_id, display_alias, key_ciphertext, key_hint, key_kid,
            supports_tools, supports_streaming, token_param, tool_reasoning_effort,
            last_tested_at, last_test_ok, last_test_message, last_test_latency_ms, created_by, updated_by)
          VALUES (
            @id, @name, @type, @endpoint, @model, @alias, @ct, @hint, @kid,
            @tools, @stream, @tokparam, @effort,
            GETDATE(), @testok, @testmsg, @latency, @actor, @actor);
          ${BUMP_VERSION}
        COMMIT;`);
  });
}

const OPS_ASSIGNED_LOCKED = `EXISTS (
  SELECT 1 FROM fc_ai_provider_assignments WITH (UPDLOCK, HOLDLOCK)
  WHERE usage = N'ops_assistant' AND provider_id = @id)`;

export type UpdateOutcome = 'ok' | 'conflict' | 'missing' | 'ops-needs-tools';

/**
 * Saves an edit. Both guards live in the UPDATE, so a concurrent assign cannot
 * slip between check and write: row_ver must match, and a tool-less save is
 * refused while the provider serves the Operations Assistant.
 */
export async function updateProvider(
  id: string,
  expectedRowVer: Buffer,
  rec: ProviderRecord,
  actor: string,
): Promise<UpdateOutcome> {
  return guard(async () => {
    const pool = await getPool();
    const r = await withDeadlockRetry(() => bindRecord(pool.request(), rec, actor)
      .input('id', sql.UniqueIdentifier, id)
      .input('rv', sql.VarBinary(8), expectedRowVer)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
          UPDATE fc_ai_providers SET
            name = @name, provider_type = @type, endpoint = @endpoint, model_id = @model,
            display_alias = @alias, key_ciphertext = @ct, key_hint = @hint, key_kid = @kid,
            supports_tools = @tools, supports_streaming = @stream, token_param = @tokparam,
            tool_reasoning_effort = @effort, last_tested_at = GETDATE(), last_test_ok = @testok,
            last_test_message = @testmsg, last_test_latency_ms = @latency,
            updated_at = GETDATE(), updated_by = @actor
          WHERE id = @id AND row_ver = @rv
            AND NOT (@tools = 0 AND ${OPS_ASSIGNED_LOCKED});
          IF @@ROWCOUNT = 1
          BEGIN
            ${BUMP_VERSION}
            COMMIT;
            SELECT 'ok' AS outcome;
          END
          ELSE
          BEGIN
            ROLLBACK;
            SELECT CASE
              WHEN NOT EXISTS (SELECT 1 FROM fc_ai_providers WHERE id = @id) THEN 'missing'
              WHEN NOT EXISTS (SELECT 1 FROM fc_ai_providers WHERE id = @id AND row_ver = @rv) THEN 'conflict'
              ELSE 'ops-needs-tools'
            END AS outcome;
          END`));
    return outcomeOf(r, ['ok', 'conflict', 'missing', 'ops-needs-tools'] as const);
  });
}

export class RepoOutcomeError extends Error {
  constructor() {
    super('AI provider settings write returned no recognisable outcome.');
    this.name = 'RepoOutcomeError';
  }
}

/** Reads the batch's final `outcome` row. A missing/unknown value throws: never guess after a commit. */
export function outcomeOf<T extends string>(r: sql.IResult<unknown>, allowed: readonly T[]): T {
  const sets = (r.recordsets as unknown as { outcome?: unknown }[][] | undefined) ?? [];
  const candidates = [...sets].reverse().map((set) => set?.[0]?.outcome);
  candidates.push((r.recordset as { outcome?: unknown }[] | undefined)?.[0]?.outcome);
  const allowedSet = new Set<string>(allowed);
  const found = candidates.find((v) => typeof v === 'string' && allowedSet.has(v));
  if (found === undefined) throw new RepoOutcomeError();
  return found as T;
}

const DEADLOCK = 1205;

/** Retries a whole batch once when SQL Server picked it as a deadlock victim (the batch was rolled back). */
async function withDeadlockRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (sqlErrorNumber(err) !== DEADLOCK) throw err;
    return fn();
  }
}

export type RecordTestOutcome = 'ok' | 'conflict' | 'missing';

/**
 * Records a retest, guarded on row_ver so it cannot overwrite a concurrent
 * edit. A failed probe updates only the test fields; capability flags are
 * rewritten only from a successful probe. The stored tool flag is kept when
 * `keepTools` is set or (checked under lock) when the provider serves the
 * Operations Assistant and the probe saw no tool call.
 */
export async function recordTest(
  id: string,
  expectedRowVer: Buffer,
  test: TestOutcome,
  caps: ProviderCapabilities,
  keepTools: boolean,
  actor: string,
): Promise<RecordTestOutcome> {
  return guard(async () => {
    const pool = await getPool();
    const r = await withDeadlockRetry(() => pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('rv', sql.VarBinary(8), expectedRowVer)
      .input('testok', sql.Bit, test.ok ? 1 : 0)
      .input('testmsg', sql.NVarChar(300), test.message.slice(0, 300))
      .input('latency', sql.Int, Math.max(0, Math.round(test.latencyMs)))
      .input('caps', sql.Bit, test.ok ? 1 : 0)
      .input('keeptools', sql.Bit, keepTools ? 1 : 0)
      .input('tools', sql.Bit, caps.supportsTools ? 1 : 0)
      .input('stream', sql.Bit, caps.supportsStreaming ? 1 : 0)
      .input('tokparam', sql.NVarChar(32), caps.tokenParam)
      .input('effort', sql.NVarChar(16), caps.toolReasoningEffort)
      .input('actor', sql.NVarChar(200), actor)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
          DECLARE @rewriteTools BIT = CASE
            WHEN @caps = 1 AND @keeptools = 0 AND (@tools = 1 OR NOT ${OPS_ASSIGNED_LOCKED}) THEN 1 ELSE 0 END;
          UPDATE fc_ai_providers SET
            last_tested_at = GETDATE(), last_test_ok = @testok,
            last_test_message = @testmsg, last_test_latency_ms = @latency,
            supports_tools = CASE WHEN @rewriteTools = 1 THEN @tools ELSE supports_tools END,
            tool_reasoning_effort = CASE WHEN @rewriteTools = 1 THEN @effort ELSE tool_reasoning_effort END,
            supports_streaming = CASE WHEN @caps = 1 THEN @stream ELSE supports_streaming END,
            token_param = CASE WHEN @caps = 1 THEN @tokparam ELSE token_param END,
            updated_by = @actor
          WHERE id = @id AND row_ver = @rv;
          IF @@ROWCOUNT = 1
          BEGIN
            ${BUMP_VERSION}
            COMMIT;
            SELECT 'ok' AS outcome;
          END
          ELSE
          BEGIN
            ROLLBACK;
            SELECT CASE WHEN EXISTS (SELECT 1 FROM fc_ai_providers WHERE id = @id) THEN 'conflict' ELSE 'missing' END AS outcome;
          END`));
    return outcomeOf(r, ['ok', 'conflict', 'missing'] as const);
  });
}

export async function deleteProviderIfUnassigned(id: string): Promise<'deleted' | 'assigned' | 'missing'> {
  return guard(async () => {
    const pool = await getPool();
    try {
      const r = await withDeadlockRetry(() => pool.request()
        .input('id', sql.UniqueIdentifier, id)
        .query(`
          SET XACT_ABORT ON;
          BEGIN TRAN;
            DELETE FROM fc_ai_providers
            WHERE id = @id
              AND NOT EXISTS (SELECT 1 FROM fc_ai_provider_assignments WITH (UPDLOCK, HOLDLOCK) WHERE provider_id = @id);
            IF @@ROWCOUNT = 1
            BEGIN
              ${BUMP_VERSION}
              COMMIT;
              SELECT 'deleted' AS outcome;
            END
            ELSE
            BEGIN
              ROLLBACK;
              SELECT CASE WHEN EXISTS (SELECT 1 FROM fc_ai_providers WHERE id = @id) THEN 'assigned' ELSE 'missing' END AS outcome;
            END`));
      return outcomeOf(r, ['deleted', 'assigned', 'missing'] as const);
    } catch (err) {
      // FK NO ACTION is the second guard against an assign/delete race.
      if (sqlErrorNumber(err) === 547) return 'assigned';
      throw err;
    }
  });
}

/**
 * Sets (providerId) or clears (null → env fallback) a usage assignment. The
 * eligibility rule (last test passed; tool support when required) is checked
 * inside the transaction under a lock on the provider row.
 */
export async function setAssignment(
  usage: AiUsage,
  providerId: string | null,
  actor: string,
  requireTools: boolean,
): Promise<'ok' | 'ineligible' | 'missing'> {
  return guard(async () => {
    const pool = await getPool();
    if (providerId === null) {
      const cleared = await withDeadlockRetry(() => pool.request()
        .input('usage', sql.NVarChar(40), usage)
        .query(`
          SET XACT_ABORT ON;
          BEGIN TRAN;
            DELETE FROM fc_ai_provider_assignments WHERE usage = @usage;
            ${BUMP_VERSION}
          COMMIT;
          SELECT 'ok' AS outcome;`));
      return outcomeOf(cleared, ['ok'] as const);
    }
    const r = await withDeadlockRetry(() => pool.request()
      .input('usage', sql.NVarChar(40), usage)
      .input('pid', sql.UniqueIdentifier, providerId)
      .input('rt', sql.Bit, requireTools ? 1 : 0)
      .input('actor', sql.NVarChar(200), actor)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
          IF NOT EXISTS (SELECT 1 FROM fc_ai_providers WITH (UPDLOCK, HOLDLOCK) WHERE id = @pid)
          BEGIN
            ROLLBACK;
            SELECT 'missing' AS outcome;
          END
          ELSE IF NOT EXISTS (
            SELECT 1 FROM fc_ai_providers
            WHERE id = @pid AND last_test_ok = 1 AND (@rt = 0 OR supports_tools = 1))
          BEGIN
            ROLLBACK;
            SELECT 'ineligible' AS outcome;
          END
          ELSE
          BEGIN
            MERGE fc_ai_provider_assignments WITH (HOLDLOCK) AS t
            USING (SELECT @usage AS usage) AS s ON t.usage = s.usage
            WHEN MATCHED THEN UPDATE SET provider_id = @pid, updated_at = GETDATE(), updated_by = @actor
            WHEN NOT MATCHED THEN INSERT (usage, provider_id, updated_by) VALUES (@usage, @pid, @actor);
            ${BUMP_VERSION}
            COMMIT;
            SELECT 'ok' AS outcome;
          END`));
    return outcomeOf(r, ['ok', 'ineligible', 'missing'] as const);
  });
}
