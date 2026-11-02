import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const query = vi.fn();
  const request = vi.fn(() => {
    const ctx: { input: ReturnType<typeof vi.fn>; query: typeof query } = { input: vi.fn(() => ctx), query };
    return ctx;
  });
  return { query, request, getReadPool: vi.fn(async () => ({ request })) };
});

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: vi.fn(async () => {
    throw new Error('assistant tools must never use the write pool');
  }),
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar' },
}));
vi.mock('@/server/db', () => ({ db: {} }));

import { AI_TOOL_DENIED_TABLES, runChatTool } from './chatTools';

async function run(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  return JSON.parse(await runChatTool(name, input)) as Record<string, unknown>;
}

beforeEach(() => {
  m.query.mockReset();
  m.getReadPool.mockClear();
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
    expect(m.getReadPool).toHaveBeenCalledTimes(1);
    expect(m.query).toHaveBeenCalledWith('SELECT TOP 5 vehicle_no, customer_name FROM fc_fleet_listing');
  });

  it('lets describe_table work for ordinary tables', async () => {
    m.query.mockResolvedValue({ recordset: [{ COLUMN_NAME: 'vehicle_no', DATA_TYPE: 'nvarchar', IS_NULLABLE: 'NO' }] });
    const r = await run('describe_table', { table: 'fc_fleet_listing' });
    expect(r.columns).toEqual(['vehicle_no nvarchar']);
  });
});
