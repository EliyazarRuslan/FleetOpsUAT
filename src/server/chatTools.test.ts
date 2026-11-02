import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  /** Tool queries (what the model asked for). */
  const query = vi.fn();
  /** The sensitive-table lookup against INFORMATION_SCHEMA (kept separate so tool-query assertions stay exact). */
  const lookup = vi.fn<(text: string) => Promise<{ recordset: { TABLE_NAME: string }[] }>>(async () => ({ recordset: [] }));
  const dispatch = (text: string) => (/COLUMN_NAME LIKE/i.test(text) ? lookup(text) : query(text));
  const request = vi.fn(() => {
    const ctx: { input: ReturnType<typeof vi.fn>; query: typeof dispatch } = { input: vi.fn(() => ctx), query: dispatch };
    return ctx;
  });
  return { query, lookup, request, getReadPool: vi.fn(async () => ({ request })) };
});

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: vi.fn(async () => {
    throw new Error('assistant tools must never use the write pool');
  }),
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar' },
}));
vi.mock('@/server/db', () => ({ db: {} }));

import { AI_TOOL_DENIED_TABLES, resetSensitiveTableCache, runChatTool, STATIC_SENSITIVE_TABLES } from './chatTools';

async function run(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  return JSON.parse(await runChatTool(name, input)) as Record<string, unknown>;
}

beforeEach(() => {
  m.query.mockReset();
  m.lookup.mockReset().mockResolvedValue({ recordset: [] });
  m.getReadPool.mockClear();
  resetSensitiveTableCache();
});

describe('list_tables', () => {
  it('omits all fc_ai_* secret/config tables, in any case', async () => {
    m.query.mockResolvedValue({
      recordset: [
        { TABLE_NAME: 'fc_fleet_listing' },
        { TABLE_NAME: 'fc_ai_providers' },
        { TABLE_NAME: 'FC_AI_PROVIDER_ASSIGNMENTS' },
        { TABLE_NAME: 'fc_ai_settings_meta' },
        { TABLE_NAME: 'fc_audit_log' },
      ],
    });
    const r = await run('list_tables', {});
    expect(r.tables).toEqual(['fc_fleet_listing', 'fc_audit_log']);
    expect(AI_TOOL_DENIED_TABLES).toHaveLength(3);
  });
});

describe('describe_table', () => {
  it.each(['fc_ai_providers', 'FC_AI_PROVIDERS', 'fc_ai_provider_assignments', 'fc_ai_settings_meta'])(
    'refuses %s without a DB call',
    async (table) => {
      const r = await run('describe_table', { table });
      expect(r.error).toBe('Table not available');
      expect(m.getReadPool).not.toHaveBeenCalled();
    },
  );

  it('still rejects schema-qualified names as invalid identifiers', async () => {
    const r = await run('describe_table', { table: 'dbo.fc_ai_providers' });
    expect(r.error).toBeDefined();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });
});

describe('query_database', () => {
  it.each([
    'SELECT * FROM fc_ai_providers',
    'select * from [dbo].[FC_AI_PROVIDERS]',
    'SELECT * FROM dbo.fc_ai_providers',
    'SELECT p.name FROM dbo.fc_ai_providers AS p',
    'SELECT x.* FROM [fc_ai_providers] x',
    'SELECT * FROM "fc_ai_providers"',
    'SELECT * FROM fc_ai/**/_providers',
    'SELECT * FROM fc_ai_/* hidden */providers',
    'SELECT * FROM FC_Ai_PrOvIdErS -- trailing comment',
    'SELECT * FROM\n  -- comment line\n  fc_ai_providers',
    'SELECT a.usage FROM fc_ai_provider_assignments a JOIN fc_fleet_listing f ON 1 = 1',
    'SELECT * FROM fc_fleet_listing WHERE vehicle_no IN (SELECT name FROM fc_ai_providers)',
    'SELECT config_version FROM fc_ai_settings_meta',
    'SELECT key_ciphertext FROM x',
    'SELECT KEY_HINT, key_kid FROM some_table',
    'SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = \'fc_ai_providers\'',
  ])('blocks %j without calling the pool', async (sqlText) => {
    const r = await run('query_database', { sql: sqlText });
    expect(r.error).toBeDefined();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
  });

  it('still blocks dynamic SQL that could assemble a table name', async () => {
    const r = await run('query_database', { sql: "SELECT 1; EXEC('SELECT * FROM fc_ai_' + 'providers')" });
    expect(r.error).toBeDefined();
    expect(m.query).not.toHaveBeenCalled();
  });

  it('lets unrelated SELECTs through on the read pool (regression)', async () => {
    m.query.mockResolvedValue({ recordset: [{ n: 1 }] });
    const r = await run('query_database', { sql: 'SELECT TOP 5 vehicle_no, customer_name FROM fc_fleet_listing' });
    expect(r).toMatchObject({ rowCount: 1, rows: [{ n: 1 }] });
    expect(m.query).toHaveBeenCalledTimes(1);
    expect(m.query).toHaveBeenCalledWith('SELECT TOP 5 vehicle_no, customer_name FROM fc_fleet_listing');
  });

  it('lets describe_table work for ordinary tables', async () => {
    m.query.mockResolvedValue({ recordset: [{ COLUMN_NAME: 'vehicle_no', DATA_TYPE: 'nvarchar', IS_NULLABLE: 'NO' }] });
    const r = await run('describe_table', { table: 'fc_fleet_listing' });
    expect(r.columns).toEqual(['vehicle_no nvarchar']);
  });
});

describe('query_database — non-ASCII identifier tricks', () => {
  it.each([
    ['fullwidth p', 'SELECT * FROM [fc_ai_ｐroviders]'],
    ['fullwidth table', 'SELECT * FROM ｆｃ_ai_providers'],
    ['zero-width space', 'SELECT * FROM [fc_ai_​providers]'],
    ['zero-width joiner', 'SELECT * FROM fc_ai_pro‍viders'],
    ['soft hyphen', 'SELECT * FROM [fc_ai_pro­viders]'],
    ['BOM', 'SELECT * FROM [fc_ai_﻿providers]'],
    ['ASCII NUL', 'SELECT * FROM [fc_ai_\u0000providers]'],
    ['fullwidth column', 'SELECT key_ｃiphertext FROM x'],
  ])('rejects %s without touching the pool', async (_label, sqlText) => {
    const r = await run('query_database', { sql: sqlText });
    expect(String(r.error)).toMatch(/non-ASCII/i);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('rejects non-ASCII even inside an N\'\' literal and points the model at NCHAR()', async () => {
    const r = await run('query_database', { sql: "SELECT TOP 5 vehicle_no FROM fc_fleet_listing WHERE customer_name LIKE N'%李%'" });
    expect(String(r.error)).toMatch(/NCHAR\(\)/);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('bypass: a quote inside a bracketed identifier cannot hide non-ASCII', async () => {
    const r = await run('query_database', { sql: "SELECT [a'] = 1, * FROM [fc_ai_ｐroviders] AS [b'] FOR JSON PATH" });
    expect(r.error).toBeDefined();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
  });

  it('still allows plain ASCII literals, including NCHAR() for a needed character', async () => {
    m.query.mockResolvedValue({ recordset: [{ n: 1 }] });
    const r = await run('query_database', { sql: "SELECT TOP 5 vehicle_no FROM fc_fleet_listing WHERE customer_name LIKE '%' + NCHAR(26446) + '%' OR model = 'Cafe''s'" });
    expect(r.error).toBeUndefined();
    expect(m.query).toHaveBeenCalledTimes(1);
  });

  it('describe_table rejects non-ASCII names with a clear message', async () => {
    const r = await run('describe_table', { table: 'fc_ai_ｐroviders' });
    expect(String(r.error)).toMatch(/non-ASCII/i);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });
});

describe('query_database — result-side filter', () => {
  // mobile_users itself is now denied by name; this exercises the result-side
  // backstop for the same shape reached through an unlisted view.
  it('never returns password hashes from SELECT * over a mobile_users-shaped view', async () => {
    const bcrypt = '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
    m.query.mockResolvedValue({
      recordset: [
        { id: 1, username: 'driver1', password_hash: bcrypt, pin_hash: bcrypt, display_name: 'Synthetic' },
        { id: 2, username: 'driver2', password_hash: bcrypt, pin_hash: null, display_name: 'Synthetic 2' },
      ],
    });
    const raw = await runChatTool('query_database', { sql: 'SELECT * FROM vw_driver_directory' });
    expect(raw).not.toContain(bcrypt);
    expect(raw).not.toContain('$2b$');
    const r = JSON.parse(raw) as { rows: Record<string, unknown>[]; droppedColumns: string[] };
    expect(r.rows[0]).toEqual({ id: 1, username: 'driver1', display_name: 'Synthetic' });
    expect(r.droppedColumns).toEqual(['password_hash', 'pin_hash']);
  });

  it('strips key_ciphertext / key_hint / key_kid from a fc_ai_providers-shaped recordset', async () => {
    const sealed = 'v1:0a1b2c3d:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBBBBBBBB==:CCCC';
    m.query.mockResolvedValue({
      recordset: [{ id: 'x', name: 'Synthetic', key_ciphertext: sealed, key_hint: '…abcd', key_kid: '0a1b2c3d', model_id: 'm' }],
    });
    // Reached e.g. through a view or synonym the name check cannot see.
    const raw = await runChatTool('query_database', { sql: 'SELECT * FROM some_view' });
    expect(raw).not.toContain(sealed);
    expect(raw).not.toContain('…abcd');
    const r = JSON.parse(raw) as { rows: Record<string, unknown>[]; droppedColumns: string[] };
    expect(r.rows[0]).toEqual({ id: 'x', name: 'Synthetic', model_id: 'm' });
    expect(r.droppedColumns).toEqual(expect.arrayContaining(['key_ciphertext', 'key_hint', 'key_kid']));
  });

  it('drops token / secret / otp / api key columns in any case and keeps look-alikes', async () => {
    m.query.mockResolvedValue({
      recordset: [{ Token: 't', runner_access_token: 't2', ClientSecret: 's', apiKey: 'k', OtpCode: '123456', otp: '1', footprint: 'keep', photo_path: '/uploads/a.jpg', passHash: 'h' }],
    });
    const r = await run('query_database', { sql: 'SELECT * FROM fc_some_table' });
    expect((r.rows as Record<string, unknown>[])[0]).toEqual({ footprint: 'keep', photo_path: '/uploads/a.jpg' });
  });

  it('redacts sealed blobs and bcrypt hashes in otherwise innocuous columns', async () => {
    m.query.mockResolvedValue({
      recordset: [{ note: 'v1:deadbeef:aaa:bbb:ccc', other: '$2a$12$abcdefghijklmnopqrstuv', plain: 'v1: hello' }],
    });
    const r = await run('query_database', { sql: 'SELECT note, other, plain FROM fc_notes' });
    expect((r.rows as Record<string, unknown>[])[0]).toEqual({ note: '[redacted]', other: '[redacted]', plain: 'v1: hello' });
  });

  it('leaves unrelated results unchanged and adds no droppedColumns', async () => {
    const row = { vehicle_no: 'SBA1234A', customer_name: 'Synthetic Pte Ltd', job_date: '2026-11-02' };
    m.query.mockResolvedValue({ recordset: [row] });
    const r = await run('query_database', { sql: 'SELECT vehicle_no, customer_name, job_date FROM fc_fleet_listing' });
    expect(r).toEqual({ rowCount: 1, truncated: false, rows: [row] });
  });

  it('redacts a cell that merely contains a sealed blob or bcrypt hash (unanchored)', async () => {
    m.query.mockResolvedValue({
      recordset: [{ a: 'x' + 'v1:deadbeef:aa:bb:cc', b: '"pw":"$2b$10$abcdefghijklmnopqrstuv"', c: 'see v1: notes' }],
    });
    const r = await run('query_database', { sql: 'SELECT a, b, c FROM fc_notes' });
    expect((r.rows as Record<string, unknown>[])[0]).toEqual({ a: '[redacted]', b: '[redacted]', c: 'see v1: notes' });
  });
});

describe('query_database — round-2 bypasses (positional renaming / FOR JSON / FOR XML)', () => {
  const BYPASSES: [string, string][] = [
    ['FOR JSON over mobile_users', 'SELECT * FROM mobile_users FOR JSON PATH'],
    ['FOR XML subquery over fc_runner_submissions', 'SELECT (SELECT * FROM fc_runner_submissions FOR XML RAW) AS j'],
    ['positional column renaming', 'SELECT REVERSE(t.c) AS c FROM (SELECT * FROM mobile_users) t(a,b,c,d,e,f,g,h)'],
    ['FOR JSON over an unlisted table', 'SELECT * FROM fc_fleet_listing FOR JSON AUTO'],
    ['FOR XML over an unlisted table', 'SELECT name FROM fc_cce_users FOR   XML PATH'],
    ['OPENJSON', "SELECT * FROM OPENJSON('[1]')"],
    ['OPENXML', 'SELECT * FROM OPENXML(1, \'/r\')'],
  ];
  it.each(BYPASSES)('blocks %s before running anything', async (_label, sqlText) => {
    const hash = '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
    m.query.mockResolvedValue({ recordset: [{ j: `[{"password_hash":"${hash}"}]`, c: hash.split('').reverse().join('') }] });
    const raw = await runChatTool('query_database', { sql: sqlText });
    const r = JSON.parse(raw) as { error?: string };
    expect(r.error).toBeDefined();
    expect(m.query).not.toHaveBeenCalled();
    expect(raw).not.toContain('$2b$');
  });
});

describe('sensitive-table deny list', () => {
  it.each([
    'SELECT * FROM users',
    'SELECT u.email FROM [dbo].[USERS] u',
    'SELECT * FROM dbo.mobile_users',
    'SELECT id FROM [mobile_devices]',
    'SELECT * FROM fc_runner_tokens',
    'SELECT * FROM fc_runner_token_events',
    'SELECT vehicle_no FROM fc_runner_submissions',
    'SELECT id FROM "fc_breakdown_submissions"',
  ])('rejects %j by table name without running it', async (sqlText) => {
    const r = await run('query_database', { sql: sqlText });
    expect(String(r.error)).toMatch(/not available/i);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('does not match names that merely contain a denied name', async () => {
    m.query.mockResolvedValue({ recordset: [{ n: 1 }] });
    const r = await run('query_database', { sql: 'SELECT TOP 5 name FROM fc_cce_users' });
    expect(r.error).toBeUndefined();
  });

  it('denies tables found by the dynamic column lookup and caches it per process', async () => {
    m.lookup.mockResolvedValue({ recordset: [{ TABLE_NAME: 'fc_partner_credentials' }] });
    const r1 = await run('query_database', { sql: 'SELECT * FROM fc_partner_credentials' });
    expect(String(r1.error)).toMatch(/not available/i);
    const r2 = await run('describe_table', { table: 'fc_partner_credentials' });
    expect(String(r2.error)).toMatch(/not available/i);
    expect(m.query).not.toHaveBeenCalled();
    expect(m.lookup).toHaveBeenCalledTimes(1);
    expect(String(m.lookup.mock.calls[0][0])).toMatch(/INFORMATION_SCHEMA\.COLUMNS/);
  });

  it('falls back to the static list with a warning when the lookup fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    m.lookup.mockRejectedValue(new Error('timeout'));
    const r = await run('query_database', { sql: 'SELECT * FROM mobile_users' });
    expect(String(r.error)).toMatch(/not available/i);
    const ok = await run('describe_table', { table: 'users' });
    expect(String(ok.error)).toMatch(/not available/i);
    expect(warn).toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('describe_table refuses static sensitive tables', async () => {
    for (const table of STATIC_SENSITIVE_TABLES) {
      const r = await run('describe_table', { table });
      expect(String(r.error)).toMatch(/not available/i);
    }
    expect(m.query).not.toHaveBeenCalled();
  });

  it('list_tables hides static and dynamically found sensitive tables', async () => {
    m.lookup.mockResolvedValue({ recordset: [{ TABLE_NAME: 'fc_partner_credentials' }] });
    m.query.mockResolvedValue({
      recordset: ['fc_fleet_listing', 'users', 'mobile_users', 'fc_runner_tokens', 'fc_partner_credentials', 'fc_cce_users'].map((TABLE_NAME) => ({ TABLE_NAME })),
    });
    const r = await run('list_tables', {});
    expect(r.tables).toEqual(['fc_fleet_listing', 'fc_cce_users']);
  });
});
