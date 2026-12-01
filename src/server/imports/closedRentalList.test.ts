import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeWorkbook } from '@/lib/spreadsheet';

// A fake write pool: records every statement and its inputs.
const calls: { text: string; inputs: Record<string, unknown> }[] = [];
vi.mock('@/lib/db', async () => {
  const mssql = (await import('mssql')).default;
  const request = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input: (name: string, _type: unknown, value: unknown) => {
        inputs[name] = value;
        return req;
      },
      query: async (text: string) => {
        calls.push({ text, inputs: { ...inputs } });
        if (text.includes('sys.columns')) return { recordset: [{ ok: 1 }] };
        if (text.includes('fc_replacement_pool') && text.includes('INSERT')) return { recordset: [{ inserted: 1 }] };
        return { recordset: [] };
      },
    };
    return req;
  };
  return { getPool: async () => ({ request }), sql: mssql };
});

const { parseClosedRentalList } = await import('./vehicleAvailabilityUploadImport');
const { commitReplacementPoolUpload, previewReplacementPoolUpload } = await import('./replacementPoolUploadImport');

type Cell = string | number | null;

// Header and rows as on the live "Closed Rental List" tab (Replacement Pool workbook, 2026-12-01).
const CLOSED_HEADER: Cell[] = [
  null, 'Parking', 'IU Unit ', 'Vehicle', 'Make & Model', 'Colour', 'ORD', 'Status', 'Age', 'Mileage',
  'VEP Install', 'Date Out', 'Sales', 'Date to Return', 'Remarks 1', 'Remarks 2', 'VEP Install', null,
  'Car Park Location based on Driver Submission',
];
const SMQ: Cell[] = [
  'Pending Close Rental', 4, 1129656154, 'SMQ2659T', 'TOYOTA CAMRY 4-DOOR SEDAN (AUTO) 2.0', 'Grey', 43774,
  'Reserved For Replacement', null, null, null, 46357, null, null, null, 'SPD1751Z / Pending recon', 'Done',
];
const SMY: Cell[] = [
  'Pending Close Rental', 3, 1220229511, 'SMY2261P', 'VOLVO XC90 T5 MOMENTUM', 'Black', 44251,
  'Pending Close Rental', null, null, null, null, 'Charmiane', 46356, '2 Remotes', 'Pending closed rental 30/11/26',
];
const POOL_HEADER: Cell[] = ['Allocation', 'Parking', 'OBU Unit ', 'Vehicle', 'Make & Model', 'Colour', 'ORD', 'Status'];
const POOL_ROW: Cell[] = ['PV 2L', 'Lv4', 1128131735, 'SLV2003X', 'CAMRY', 'White', null, 'Available'];

function workbook(closed: Cell[][] | null): Promise<Buffer> {
  const sheets: { name: string; rows: Cell[][] }[] = [{ name: 'Replacement Pool', rows: [POOL_HEADER, POOL_ROW] }];
  if (closed) sheets.push({ name: 'Closed Rental List', rows: closed });
  return writeWorkbook(sheets);
}

beforeEach(() => {
  calls.length = 0;
});

describe('parseClosedRentalList', () => {
  it('reads the tab by header name, skipping rows without a plate', async () => {
    const tab = await parseClosedRentalList(await workbook([CLOSED_HEADER, SMQ, [null, null, null, null], SMY]));
    expect(tab?.spec.sourceTab).toBe('CLOSE_RENTAL');
    expect(tab?.rows.map((r) => r.plate)).toEqual(['SMQ2659T', 'SMY2261P']);
    expect(tab?.skipped).toBe(1);
    const smq = tab!.rows[0].values;
    expect(smq).toMatchObject({
      category: 'Pending Close Rental',
      parking: '4',
      obu_unit: '1129656154',
      make_model: 'TOYOTA CAMRY 4-DOOR SEDAN (AUTO) 2.0',
      status: 'Reserved For Replacement',
      ord_date: '2019-11-05',
      date_out: '2026-12-01',
      remarks: 'SPD1751Z / Pending recon',
    });
    const smy = tab!.rows[1].values;
    expect(smy.sales).toBe('Charmiane');
    expect(smy.date_ready_to_return).toBe('2026-11-30');
    expect(smy.remarks).toBe('Pending closed rental 30/11/26 / 2 Remotes'); // Remarks 2 + Remarks 1
  });

  it('is null when the workbook has no Closed Rental List tab', async () => {
    expect(await parseClosedRentalList(await workbook(null))).toBeNull();
  });
});

describe('Replacement Pool upload — Close Rental list', () => {
  it('fully replaces the CLOSE_RENTAL tab with the sheet rows', async () => {
    const result = await commitReplacementPoolUpload(await workbook([CLOSED_HEADER, SMQ, SMY]));
    expect(result.errors).toEqual([]);
    const del = calls.find((c) => c.text.includes('DELETE FROM fc_vehicle_availability'));
    expect(del?.inputs.t).toBe('CLOSE_RENTAL');
    const inserts = calls.filter((c) => c.text.includes('INSERT INTO fc_vehicle_availability'));
    expect(inserts.map((c) => [c.inputs.source_tab, c.inputs.vehicle_no])).toEqual([
      ['CLOSE_RENTAL', 'SMQ2659T'],
      ['CLOSE_RENTAL', 'SMY2261P'],
    ]);
    expect(result.results).toContainEqual({ label: 'CLOSE_RENTAL loaded', value: 2, tone: 'success' });
    // The pool tab still upserts as before.
    expect(calls.some((c) => c.text.includes('fc_replacement_pool') && c.inputs.vehicle === 'SLV2003X')).toBe(true);
  });

  it('leaves the Close Rental list alone when the workbook has no such tab', async () => {
    const result = await commitReplacementPoolUpload(await workbook(null));
    expect(calls.some((c) => c.text.includes('fc_vehicle_availability'))).toBe(false);
    expect(result.results.some((r) => r.label.includes('Close Rental list left unchanged'))).toBe(true);
  });

  it('leaves the Close Rental list alone when the tab has no vehicles (never wipes it)', async () => {
    await commitReplacementPoolUpload(await workbook([CLOSED_HEADER, [null, null, null, null]]));
    expect(calls.some((c) => c.text.includes('fc_vehicle_availability'))).toBe(false);
  });

  it('previews the Close Rental tab beside the pool', async () => {
    const preview = await previewReplacementPoolUpload(await workbook([CLOSED_HEADER, SMQ, SMY]));
    expect(preview.tabs[1]).toMatchObject({ name: 'CLOSE_RENTAL ("Closed Rental List")', rows: 2 });
    expect(preview.tabs[1].detail).toContain('Full replace');
  });
});
