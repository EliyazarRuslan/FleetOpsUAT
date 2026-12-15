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
  createdVehicles: 0,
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
      if (/INSERT INTO vehicles/.test(text)) return { recordset: [{ n: m.createdVehicles }] };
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

import { commitUpload, previewUpload, suggestMapping } from './fleetUploadImport';

const HEADER = ['Vehicle No', 'Last Servicing Date', 'Last Servicing Mileage', 'Model'];
const MAPPING = { 'Vehicle No': 'vehicle_no', 'Last Servicing Date': 'last_servicing_date', 'Last Servicing Mileage': 'last_servicing_mileage', Model: 'model' };

const sheet = (rows: unknown[][]) => writeWorkbook([{ name: 'Fleet', rows: [HEADER, ...rows] }]);
const merge = () => m.queries.find((q) => /MERGE fc_fleet_listing/.test(q))!;

beforeEach(() => {
  m.queries.length = 0;
  m.bulkTables.length = 0;
  m.existingIds = ['SGB1234A'];
  m.keptRows = [];
  m.createdVehicles = 0;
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

describe('commitUpload — spreadsheet error literals', () => {
  type BulkTable = {
    columns: { add: { mock: { calls: unknown[][] } } };
    rows: { add: { mock: { calls: unknown[][] } } };
  };

  function bulkRecords(): Record<string, unknown>[] {
    const table = m.bulkTables[0] as BulkTable;
    const cols = table.columns.add.mock.calls.map((c) => c[0] as string);
    return table.rows.add.mock.calls.map((values) => Object.fromEntries(cols.map((c, i) => [c, values[i]])));
  }

  it('stores #N/A-style cells as NULL in text, people, yes/no and number columns', async () => {
    const header = ['Vehicle No', 'Vehicle Type', 'CCE Customer', 'Backup CCE', 'With Car Track', 'Age Of Vehicle', 'Model'];
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [header, ['SGB1234A', '#N/A', ' #n/a ', '#REF!', '#VALUE!', '#NUM!', 'N/A']] }]);
    const mapping = {
      'Vehicle No': 'vehicle_no', 'Vehicle Type': 'vehicle_type', 'CCE Customer': 'cce_customer',
      'Backup CCE': 'backup_cce', 'With Car Track': 'with_car_track', 'Age Of Vehicle': 'age_of_vehicle', Model: 'model',
    };
    const result = await commitUpload(buf, mapping, 1);
    expect(result.errors).toEqual([]);
    expect(bulkRecords()).toEqual([{
      vehicle_no: 'SGB1234A', vehicle_type: null, cce_customer: null, backup_cce: null,
      with_car_track: null, age_of_vehicle: null, model: 'N/A',
    }]);
  });

  it('skips a row whose Vehicle No is an error literal', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [['Vehicle No', 'Model'], ['#N/A', 'Hiace']] }]);
    const result = await commitUpload(buf, { 'Vehicle No': 'vehicle_no', Model: 'model' }, 1);
    expect(result.skipped).toBe(1);
    expect(result.errors[0]).toMatch(/missing Vehicle No/);
  });
});

describe('suggestMapping — vehicle type header', () => {
  const mapOne = (header: string) => suggestMapping(['Vehicle No', header])[header];

  it.each(['Vehicle Type', 'Type', 'Category', 'Class', 'Vehicle Category'])('maps %j to vehicle_type', (header) => {
    expect(mapOne(header)).toBe('vehicle_type');
  });

  it.each(['Claim Type', 'Contract Type', 'Rental Category', 'Insurance Class'])(
    'does not guess vehicle_type from a generic word inside %j',
    (header) => {
      expect(mapOne(header)).not.toBe('vehicle_type');
    },
  );

  it('keeps Type of Vehicle on its own column', () => {
    expect(mapOne('Type of Vehicle')).toBe('type_of_vehicle');
  });
});

describe('suggestMapping — short or fragmentary headers', () => {
  const mapOne = (header: string) => suggestMapping([header])[header];

  it.each(['Status', 'No.', 'No', 'ID', 'Date', 'Due', 'Key', 'Contract', 'Inspection'])(
    'leaves %j unmapped instead of guessing a longer column',
    (header) => {
      expect(mapOne(header)).toBeNull();
    },
  );

  it('does not read "age" inside "Mileage" as Age Of Vehicle', () => {
    expect(mapOne('Mileage')).not.toBe('age_of_vehicle');
    expect(mapOne('Age')).toBe('age_of_vehicle');
  });

  it.each([
    ['Vehicle No', 'vehicle_no'],
    ['Car Plate', 'vehicle_no'],
    ['Back Up CCE', 'backup_cce'],
    ['Backup', 'backup_cce'],
    ['CCE', 'cce_customer'],
    ['No Repl/C&D/Termination clause', 'no_repl_clause'],
    ['VEP Install', 'vep_install'],
    ['With Car Track GPS', 'with_car_track'],
    ['Next Servicing  Date', 'next_servicing_date'],
    ['Servicing\nCannot Miss', 'servicing_cannot_miss'],
    ['PIC Contract\n(Ops Remarks)', 'pic_contract'],
    ['COE Expiry', 'coe_end'],
    ['Remarks', 'remarks_1'],
  ])('still maps %j to %s', (header, key) => {
    expect(mapOne(header)).toBe(key);
  });
});

describe('commitUpload — date cells (day-first, timezone-safe)', () => {
  // Run under TZ=Asia/Singapore and TZ=UTC: the old `new Date(text).toISOString()`
  // only shifted dates on the SGT server, so both zones must agree.
  type BulkTable = {
    columns: { add: { mock: { calls: unknown[][] } } };
    rows: { add: { mock: { calls: unknown[][] } } };
  };
  function bulkRecords(): Record<string, unknown>[] {
    const table = m.bulkTables[0] as BulkTable;
    const cols = table.columns.add.mock.calls.map((c) => c[0] as string);
    return table.rows.add.mock.calls.map((values) => Object.fromEntries(cols.map((c, i) => [c, values[i]])));
  }
  const header = ['Vehicle No', 'Reg Date', 'COE End', 'LTA Due Date'];
  const mapping = { 'Vehicle No': 'vehicle_no', 'Reg Date': 'reg_date', 'COE End': 'coe_end', 'LTA Due Date': 'lta_due_date' };

  it('stores text dates as written, day-first, never a day early', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [
      header,
      ['SGA0001A', '13 Mar 2024', '03/04/2026', '13/03/2026'],
      ['SGA0002B', '13-Mar-24', '2 Sept 2026', '2026-04-03'],
    ] }]);
    const result = await commitUpload(buf, mapping, 1);
    expect(result.errors).toEqual([]);
    expect(result.unparsedDateCount).toBe(0);
    expect(bulkRecords()).toEqual([
      { vehicle_no: 'SGA0001A', reg_date: '2024-03-13', coe_end: '2026-04-03', lta_due_date: '2026-03-13' },
      { vehicle_no: 'SGA0002B', reg_date: '2024-03-13', coe_end: '2026-09-02', lta_due_date: '2026-04-03' },
    ]);
  });

  it('reads real Excel date cells and bare serials', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [
      header,
      ['SGA0003C', new Date(Date.UTC(2024, 2, 13)), 45364, null],
    ] }]);
    const result = await commitUpload(buf, mapping, 1);
    expect(result.unparsedDateCount).toBe(0);
    expect(bulkRecords()).toEqual([
      { vehicle_no: 'SGA0003C', reg_date: '2024-03-13', coe_end: '2024-03-13', lta_due_date: null },
    ]);
  });

  it('keeps impossible or partial dates as raw text and reports each cell', async () => {
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [
      header,
      ['SGA0004D', '31/02/2026', 'Mar 2024', 'TBC'],
      ['SGA0005E', '3/4/26', '#N/A', ''],
    ] }]);
    const result = await commitUpload(buf, mapping, 1);
    expect(result.errors).toEqual([]);
    expect(result.unparsedDateCount).toBe(4);
    expect(result.unparsedDates).toEqual([
      { row: 2, field: 'reg_date', value: '31/02/2026' },
      { row: 2, field: 'coe_end', value: 'Mar 2024' },
      { row: 2, field: 'lta_due_date', value: 'TBC' },
      { row: 3, field: 'reg_date', value: '3/4/26' },
    ]);
    expect(bulkRecords()).toEqual([
      { vehicle_no: 'SGA0004D', reg_date: '31/02/2026', coe_end: 'Mar 2024', lta_due_date: 'TBC' },
      { vehicle_no: 'SGA0005E', reg_date: '3/4/26', coe_end: null, lta_due_date: null },
    ]);
  });

  it('caps the reported cells but keeps the full count', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`SGX${String(i).padStart(4, '0')}Z`, 'TBC', null, null]);
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [header, ...rows] }]);
    const result = await commitUpload(buf, mapping, 1);
    expect(result.unparsedDateCount).toBe(60);
    expect(result.unparsedDates).toHaveLength(50);
  });
});

describe('commitUpload — vehicles master gets the new plates', () => {
  const insert = () => m.queries.find((q) => /INSERT INTO vehicles/.test(q));

  it('creates a vehicles row for every uploaded plate that has none, after the MERGE', async () => {
    m.createdVehicles = 2;
    const result = await commitUpload(await sheet([['SGB1234A', '', '', 'Civic'], ['GBN3713J', '', '', 'E-Berlingo']]), MAPPING, 1);

    const sqlText = insert();
    expect(sqlText).toBeDefined();
    expect(m.queries.indexOf(sqlText!)).toBeGreaterThan(m.queries.indexOf(merge()));
    // Copied from the listing rows this upload touched, never from other plates.
    expect(sqlText).toMatch(/FROM fc_fleet_listing f\s+INNER JOIN #fleet_upload src ON f\.id = src\.vehicle_no/);
    // Same plate written with spaces or another case is the same vehicle.
    expect(sqlText).toMatch(/NOT EXISTS \(SELECT 1 FROM vehicles v WHERE UPPER\(REPLACE\(v\.vehicle_number, ' ', ''\)\)/);
    expect(sqlText).toContain("'fleet_listing'");
    expect(result.syncedVehicles).toBe(2);
  });

  it('runs the insert even when no shared column is mapped', async () => {
    const onlyPlate = await writeWorkbook([{ name: 'Fleet', rows: [['Vehicle No'], ['GBN3713J']] }]);
    await commitUpload(onlyPlate, { 'Vehicle No': 'vehicle_no' }, 1);
    expect(insert()).toBeDefined();
  });
});

describe('commitUpload — vehicles shared-field sync', () => {
  const sync = () => m.queries.find((q) => /UPDATE v SET/.test(q))!;

  // vehicles.model is NOT NULL: a sheet row with a blank Model (e.g. the
  // "New Cars" section row on PROD, 2026-12-15) failed the whole import with
  // "Cannot insert the value NULL into column 'model'". Keep the stored model.
  it('keeps the stored model when the sheet leaves Model blank', async () => {
    m.existingIds = ['SGB1234A'];
    const result = await commitUpload(await sheet([['SGB1234A', '', '', '']]), MAPPING, 1);

    expect(result.errors).toEqual([]);
    expect(sync()).toContain("model = COALESCE(NULLIF(LTRIM(RTRIM(src.model)), ''), v.model)");
    expect(sync()).not.toMatch(/model = src\.model/);
  });

  it('still copies nullable shared fields as given', async () => {
    const header = ['Vehicle No', 'Customer Name'];
    const buf = await writeWorkbook([{ name: 'Fleet', rows: [header, ['SGB1234A', 'Acme']] }]);
    await commitUpload(buf, { 'Vehicle No': 'vehicle_no', 'Customer Name': 'customer_name' }, 1);
    expect(sync()).toContain('customer_name = src.customer_name');
  });
});

describe('Vehicle No without a digit is not a plate', () => {
  // A section heading in the Vehicle No column ("New Cars") was imported as a
  // plate and later broke the vehicles sync. Every plate carries a digit.
  function plates(): unknown[] {
    const table = m.bulkTables[0] as { rows: { add: { mock: { calls: unknown[][] } } } };
    return table.rows.add.mock.calls.map((values) => values[0]);
  }

  it('skips heading rows on commit without flagging an error', async () => {
    m.existingIds = [];
    const result = await commitUpload(await sheet([
      ['New Cars', '', '', ''],
      ['SGB1234A', '', '', 'Civic'],
      ['  Long term  ', '', '', ''],
    ]), MAPPING, 1);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ created: 1, updated: 0, skipped: 2 });
    expect(plates()).toEqual(['SGB1234A']);
  });

  it('leaves heading rows out of the preview counts', async () => {
    m.existingIds = [];
    const result = await previewUpload(await sheet([['New Cars', '', '', ''], ['SGB1234A', '', '', 'Civic']]));
    expect(result).toMatchObject({ newCount: 1, updateCount: 0 });
  });
});
