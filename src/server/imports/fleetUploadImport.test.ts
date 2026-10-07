import { describe, it, expect, vi, beforeEach } from 'vitest';
import { writeWorkbook } from '@/lib/spreadsheet';

/**
 * commitUpload — the fleet sheet is a snapshot; a CCE's manual Last
 * Servicing correction (last_servicing_source = 'MANUAL') must survive the
 * next upload unless the sheet carries a NEWER servicing date. Pinned: the
 * MERGE guards both servicing columns with that rule, and the kept plates
 * come back on the result.
 */

const m = vi.hoisted(() => ({
  queries: [] as string[],
  bulkTables: [] as unknown[],
  existingIds: [] as string[],
  keptRows: [] as { id: string }[],
}));

vi.mock('@/lib/db', () => {
  class Transaction { begin = vi.fn(async () => {}); commit = vi.fn(async () => {}); rollback = vi.fn(async () => {}); }
  class Table {
    name: string; create = false;
    columns = { add: vi.fn() };
    rows = { add: vi.fn() };
    constructor(name: string) { this.name = name; }
  }
  class Request {
    bulk = vi.fn(async (table: unknown) => { m.bulkTables.push(table); });
    query = vi.fn(async (text: string) => {
      m.queries.push(text);
      if (/last_servicing_source = 'MANUAL'/.test(text) && /^\s*SELECT/i.test(text)) return { recordset: m.keptRows };
      return { recordset: [] };
    });
  }
  const poolRequest = () => {
    const ctx = {
      input: () => ctx,
      query: vi.fn(async (text: string) => {
        m.queries.push(text);
        return { recordset: m.existingIds.map((id) => ({ id })) };
      }),
    };
    return ctx;
  };
  return {
    getPool: vi.fn(async () => ({ request: poolRequest })),
    sql: { Transaction, Table, Request, NVarChar: () => 'NVarChar' },
  };
});
vi.mock('./nameNormalization', () => ({
  loadCceNormalizer: vi.fn(async () => (v: string) => v),
  loadSalesmanNormalizer: vi.fn(async () => (v: string) => v),
}));

import { commitUpload } from './fleetUploadImport';

const HEADER = ['Vehicle No', 'Last Servicing Date', 'Last Servicing Mileage', 'Model'];
const MAPPING = { 'Vehicle No': 'vehicle_no', 'Last Servicing Date': 'last_servicing_date', 'Last Servicing Mileage': 'last_servicing_mileage', Model: 'model' };

const sheet = (rows: unknown[][]) => writeWorkbook([{ name: 'Fleet', rows: [HEADER, ...rows] }]);
const merge = () => m.queries.find((q) => /MERGE fc_fleet_listing/.test(q))!;

beforeEach(() => {
  m.queries.length = 0;
  m.bulkTables.length = 0;
  m.existingIds = ['SGB1234A'];
  m.keptRows = [];
});

describe('commitUpload — manual last-servicing corrections', () => {
  it('guards both servicing columns in the MERGE and reports the kept plates', async () => {
    m.keptRows = [{ id: 'SGB1234A' }];
    const buf = await sheet([['SGB1234A', '2026-08-01', '119,628', 'Hiace'], ['SGC9999Z', '2026-09-01', '50,000', 'Hiace']]);
    const result = await commitUpload(buf, MAPPING, 1);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ created: 1, updated: 1, keptManualServicing: ['SGB1234A'] });

    const text = merge();
    for (const col of ['last_servicing_mileage', 'last_servicing_date']) {
      expect(text).toMatch(new RegExp(`${col} = CASE WHEN \\(t\\.last_servicing_source = 'MANUAL'[\\s\\S]*?THEN t\\.${col} ELSE src\\.${col} END`));
    }
    // The "newer sheet date wins" rule compares the sheet's date to the row's.
    expect(text).toMatch(/TRY_CONVERT\(date, NULLIF\(LTRIM\(RTRIM\(src\.last_servicing_date\)\), ''\), 23\)/);
    expect(text).toMatch(/model = src\.model/);
    expect(text).not.toMatch(/model = CASE/);

    const kept = m.queries.find((q) => /^\s*SELECT t\.id/.test(q))!;
    expect(kept).toMatch(/#fleet_upload/);
    expect(kept).toMatch(/last_servicing_source = 'MANUAL'/);
  });

  it('treats an unmapped sheet date as "not newer" so the manual figure is kept', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [['Vehicle No', 'Last Servicing Mileage'], ['SGB1234A', '119,628']] }]);
    const result = await commitUpload(buf, { 'Vehicle No': 'vehicle_no', 'Last Servicing Mileage': 'last_servicing_mileage' }, 1);
    expect(result.errors).toEqual([]);
    expect(merge()).toMatch(/last_servicing_mileage = CASE WHEN \(t\.last_servicing_source = 'MANUAL' AND \(NULL IS NULL/);
  });

  it('leaves the MERGE plain and skips the kept-plates query when no servicing column is mapped', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [['Vehicle No', 'Model'], ['SGB1234A', 'Hiace']] }]);
    const result = await commitUpload(buf, { 'Vehicle No': 'vehicle_no', Model: 'model' }, 1);
    expect(result.keptManualServicing).toEqual([]);
    expect(merge()).not.toMatch(/CASE WHEN/);
    expect(m.queries.some((q) => /^\s*SELECT t\.id/.test(q))).toBe(false);
  });
});
