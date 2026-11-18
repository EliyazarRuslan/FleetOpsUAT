import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { dateToSerial, objectsToRows, readWorkbook, rowsToObjects, writeWorkbook } from './spreadsheet';

const D = new Date(Date.UTC(2023, 2, 15)); // Excel serial 45000

describe('spreadsheet round-trip', () => {
  it('writes and reads a dense grid with nulls preserved', async () => {
    const buf = await writeWorkbook([
      { name: 'S1', rows: [['a', 'b', null], [1, true, 'x'], [null, null, null], [2.5, 'y', null]] },
    ]);
    const wb = await readWorkbook(buf);
    expect(wb.sheetNames).toEqual(['S1']);
    expect(wb.sheets.get('S1')?.rows).toEqual([
      ['a', 'b', null],
      [1, true, 'x'],
      [null, null, null],
      [2.5, 'y', null],
    ]);
  });

  it('keeps sheet order and names', async () => {
    const buf = await writeWorkbook([
      { name: 'Long Term ', rows: [['h']] },
      { name: 'LOUST', rows: [['h']] },
    ]);
    const wb = await readWorkbook(buf);
    expect(wb.sheetNames).toEqual(['Long Term ', 'LOUST']);
  });

  it("dates: 'date' mode returns a UTC Date", async () => {
    const buf = await writeWorkbook([{ name: 'S', rows: [['d'], [D]] }]);
    const wb = await readWorkbook(buf, { dates: 'date' });
    const v = wb.sheets.get('S')?.rows[1][0];
    expect(v).toBeInstanceOf(Date);
    expect((v as Date).toISOString().slice(0, 10)).toBe('2023-03-15');
  });

  it("dates: 'serial' mode returns the Excel serial number", async () => {
    const buf = await writeWorkbook([{ name: 'S', rows: [['d'], [D]] }]);
    const wb = await readWorkbook(buf, { dates: 'serial' });
    expect(wb.sheets.get('S')?.rows[1][0]).toBe(45000);
    expect(dateToSerial(D)).toBe(45000);
  });

  it("dates: 'text' mode stringifies dates, numbers and booleans", async () => {
    const buf = await writeWorkbook([{ name: 'S', rows: [['d', 'n', 'b'], [D, 12.5, false]] }]);
    const wb = await readWorkbook(buf, { dates: 'text' });
    expect(wb.sheets.get('S')?.rows[1]).toEqual(['2023-03-15', '12.5', 'FALSE']);
  });

  it('a date-formatted cell holding a number no date can express reads as blank instead of failing the sheet', async () => {
    // Seen in a Google Sheets export: a long number in a column formatted as a date.
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getRow(1).values = ['plate', 'when', 'ok'];
    ws.getRow(2).values = ['SGA1A', 1e9, D];
    ws.getCell('B2').numFmt = 'dd/mm/yyyy';
    ws.getCell('C2').numFmt = 'dd/mm/yyyy';
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    for (const dates of ['text', 'serial', 'date'] as const) {
      const row = (await readWorkbook(buf, { dates })).sheets.get('S')?.rows[1];
      expect(row?.[0]).toBe('SGA1A');
      expect(row?.[1]).toBeNull();
    }
    expect((await readWorkbook(buf, { dates: 'text' })).sheets.get('S')?.rows[1]?.[2]).toBe('2023-03-15');
  });

  it('reads the value of a formula filled down a column (shared formula), never "[object Object]"', async () => {
    // Google Sheets exports a filled-down formula as one master cell plus cells that share it.
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getRow(1).values = ['plate', 'customer', 'when'];
    ws.getCell('A2').value = 'SGA1A';
    ws.getCell('B2').value = { formula: 'UPPER("acme")', result: 'ACME' };
    ws.getCell('C2').value = { formula: 'TODAY()', result: D };
    ws.getCell('A3').value = 'SGB2B';
    ws.getCell('B3').value = { sharedFormula: 'B2', result: 'BETA' } as ExcelJS.CellValue;
    ws.getCell('C3').value = { sharedFormula: 'C2', result: D } as ExcelJS.CellValue;
    const rows = (await readWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), { dates: 'text' })).sheets.get('S')?.rows;
    expect(rows?.[1]).toEqual(['SGA1A', 'ACME', '2023-03-15']);
    expect(rows?.[2]).toEqual(['SGB2B', 'BETA', '2023-03-15']);
  });

  it('rejects garbage input', async () => {
    await expect(readWorkbook(Buffer.from('not a workbook'))).rejects.toThrow();
  });
});

describe('rowsToObjects', () => {
  it('keys by header, drops blank rows, suffixes duplicate and blank headers', () => {
    const out = rowsToObjects([
      ['Plate', 'Plate', '', 'Make'],
      ['SBA1', 'x', 'y', 'BMW'],
      [null, '', null, null],
      ['SBA2', null, null, 'Kia'],
    ]);
    expect(out).toEqual([
      { Plate: 'SBA1', Plate_1: 'x', __EMPTY: 'y', Make: 'BMW' },
      { Plate: 'SBA2', Plate_1: null, __EMPTY: null, Make: 'Kia' },
    ]);
  });

  it('returns no rows for a header-only sheet', () => {
    expect(rowsToObjects([['a', 'b']])).toEqual([]);
    expect(rowsToObjects([])).toEqual([]);
  });
});

describe('objectsToRows', () => {
  it('unions keys in first-seen order and fills gaps with null', () => {
    expect(objectsToRows([{ a: 1, b: 2 }, { b: 3, c: 4 }])).toEqual([
      ['a', 'b', 'c'],
      [1, 2, null],
      [null, 3, 4],
    ]);
  });
});
