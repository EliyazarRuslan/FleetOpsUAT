import { describe, it, expect } from 'vitest';
import { writeWorkbook } from '@/lib/spreadsheet';
import { parseWorkbook } from './replacementPoolUploadImport';

/** Build a "Replacement Pool" workbook with KPI rows above the header, like the ops file. */
function buildWorkbook(header: unknown[], rows: unknown[][]): Promise<Buffer> {
  const aoa: unknown[][] = [
    [null, null, null, null, null, 'Total Replacement out =', null, 31],
    [null, null, null, null, null, 'RPL ready , not collected ='],
    [],
    header,
    [null, null, null, null, 'Permanant Replacement Fleet'], // section divider (no plate)
    ...rows,
  ];
  return writeWorkbook([{ name: 'Replacement Pool', rows: aoa }]);
}

const HEADER = [
  'Allocation', 'Parking', 'OBU Unit ', 'Vehicle', 'Make & Model', 'Colour', 'ORD', 'Status',
  'New Remarks', 'VEP Install', 'Date Out', 'No of Days Out', null, 'Date Ready to Return',
  'Remarks', 'Car Park Location', 'Car Park Location based on Driver Submission',
  'In-Car Camera', 'Ownership', 'Mileage', 'Location',
  'Replacement\n (Accident Repairs / Servicing)', 'LE', 'Customer', 'Reservation Date',
];

describe('parseWorkbook — Replacement Pool "Parking" → car_park_location', () => {
  it('maps the Parking column onto car_park_location and ignores the sheet "Car Park Location" column', async () => {
    const buf = await buildWorkbook(HEADER, [
      ['PV BMPV', 'Lv4', 1128131735, 'SLV2003X', 'ALPHARD', 'White', null, 'Replacement',
        null, 'Done', null, -11, null, null, 'remark', 'Spottis', '#REF!'],
      ['PV BMPV', 3, 1128418927, 'SLZ9147Y', 'ALPHARD', 'Black', null, 'Available',
        null, 'Done', null, '', null, null, null, 'Spottis', null],
      ['Daily Standby', 'TPY Lv1', null, 'SBB8989K', 'CAMRY', null, null, 'Available'],
    ]);
    const { rows, mappedCols } = await parseWorkbook(buf);

    expect(mappedCols).toContain('car_park_location');
    expect(mappedCols).toContain('car_park_driver');
    expect(mappedCols.filter((c) => c === 'car_park_location')).toHaveLength(1);

    const byPlate = Object.fromEntries(rows.map((r) => [r.vehicle, r.values]));
    expect(byPlate.SLV2003X.car_park_location).toBe('Lv4');
    expect(byPlate.SLZ9147Y.car_park_location).toBe('3'); // numeric level cell coerced to text
    expect(byPlate.SBB8989K.car_park_location).toBe('TPY Lv1');
    // "Spottis" from the legacy "Car Park Location" column must not leak in.
    expect(Object.values(byPlate).some((v) => v.car_park_location === 'Spottis')).toBe(false);
    // Driver-submission column still resolves independently ("#REF!" is cleaned to null).
    expect(byPlate.SLV2003X.car_park_driver).toBeNull();
  });

  it('leaves car_park_location unmapped when the sheet has no Parking column (older layout)', async () => {
    const header = HEADER.filter((h) => h !== 'Parking');
    const buf = await buildWorkbook(header, [
      ['PV BMPV', 1128131735, 'SLV2003X', 'ALPHARD', 'White', null, 'Replacement',
        null, 'Done', null, -11, null, null, 'remark', 'Spottis', null],
    ]);
    const { rows, mappedCols } = await parseWorkbook(buf);
    expect(mappedCols).not.toContain('car_park_location');
    expect(rows[0].vehicle).toBe('SLV2003X');
    expect(rows[0].values.car_park_location).toBeUndefined();
  });
});

describe('buildReplacementPoolTemplate', () => {
  it('round-trips: every template header maps to a pool column', async () => {
    const { buildReplacementPoolTemplate, REPLACEMENT_POOL_COLUMNS } = await import('./replacementPoolUploadImport');
    const parsed = await parseWorkbook(await buildReplacementPoolTemplate());
    expect(parsed.rows).toEqual([]);
    expect([...parsed.mappedCols].sort()).toEqual([...REPLACEMENT_POOL_COLUMNS].sort());
  });
});
