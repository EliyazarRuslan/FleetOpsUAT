import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseWorkbook } from './vehicleAvailabilityUploadImport';

// Header rows mirror the live ops workbook ("Availability As Of 2024.xlsx"):
// "Parking" sits at index 1 (column B) on the Available sheet and at index 3
// (column D) on LOUST.
const AVAILABLE_HEADER = [
  ' ', 'Parking', 'OBU Unit ', 'Vehicle No.', 'Make & Model', 'Color', 'ORD', 'Status',
  'Age Yr', 'Mileage', 'Contract End date', 'VEP Install', 'Date Out', 'No of Days Out',
  'Date Ready to Return', ' ', 'Remarks', 'Cartrack', 'Car Park Location', ' ',
  'In-Car Camera', 'Ownership', 'Mileage', 'Location',
  'Replacement\n (Accident Repairs / Servicing)', 'LE', 'Customer', 'Reservation Date',
  'Test Drive Date / Time', 'Roll-out Date', 'Rental Period (ST)', 'Rental Period (LT)',
];
const LOUST_HEADER = [
  'p', 'OBU Unit ', 'Vehicle No.', 'Parking', 'AIG ', 'Colour', 'ORD', 'Status',
  'VEP Install', 'Contract End date', 'Date Out', 'No of Days Out', 'Date Ready to Return',
  null, 'Remarks',
];
const LONG_TERM_HEADER = [
  'OBU Unit ', 'Vehicle', 'Make & Model', 'Colour', 'ORD', 'Status', 'Date Out',
  'Company', 'Sales', 'Contract End Date',
];

function buildWorkbook(rows: {
  available?: unknown[][];
  loust?: unknown[][];
  longTerm?: unknown[][];
  availableHeader?: unknown[];
}): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([rows.availableHeader ?? AVAILABLE_HEADER, ...(rows.available ?? [])]),
    'Available  ST  TD  Workshop',
  );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([LOUST_HEADER, ...(rows.loust ?? [])]), 'LOUST');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([LONG_TERM_HEADER, ...(rows.longTerm ?? [])]), 'Long Term ');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('parseWorkbook — AVAILABLE sheet (Parking column at index 1)', () => {
  it('maps every field to the right column', () => {
    // Excel serial 45000 = 2023-03-15
    const row = [
      'Available', 'TPY Lv3', 1224486208, 'SNR2634Y', 'BMW 420I', 'Black', 45000, 'Short Term',
      1.969863014, 41030, 45001, 'Done', 45002, -24, 45003, null, 'remark text', 'Y',
      'B2-11', null, 'Cam', 'GBCR', 264320, 'Yard', 'Repl info', 'LE1', 'ACME PTE LTD',
      45004, 45005.5, 45006, 'ST period', 'LT period',
    ];
    const [available] = parseWorkbook(buildWorkbook({ available: [row] }));
    expect(available.rows).toHaveLength(1);
    const v = available.rows[0].values;
    expect(available.rows[0].plate).toBe('SNR2634Y');
    expect(v.category).toBe('Available');
    expect(v.parking).toBe('TPY Lv3');
    expect(v.obu_unit).toBe('1224486208');
    expect(v.make_model).toBe('BMW 420I');
    expect(v.colour).toBe('Black');
    expect(v.ord_date).toBe('2023-03-15');
    expect(v.status).toBe('Short Term');
    expect(v.age_years).toBe('2');
    expect(v.mileage).toBe('41030');
    expect(v.contract_end_date).toBe('2023-03-16');
    expect(v.vep_install).toBe('Done');
    expect(v.date_out).toBe('2023-03-17');
    expect(v.days_out).toBe('-24');
    expect(v.date_ready_to_return).toBe('2023-03-18');
    expect(v.remarks).toBe('remark text');
    expect(v.cartrack).toBe('Y');
    expect(v.car_park_location).toBe('B2-11');
    expect(v.in_car_camera).toBe('Cam');
    expect(v.ownership).toBe('GBCR');
    expect(v.location).toBe('Yard');
    expect(v.replacement_info).toBe('Repl info');
    expect(v.le).toBe('LE1');
    expect(v.customer).toBe('ACME PTE LTD');
    expect(v.reservation_date).toBe('2023-03-19');
    expect(v.test_drive_datetime).toBe('2023-03-20 12:00');
    expect(v.roll_out_date).toBe('2023-03-21');
    expect(v.rental_period_st).toBe('ST period');
    expect(v.rental_period_lt).toBe('LT period');
  });
});

describe('parseWorkbook — LOUST sheet (Parking column at index 3)', () => {
  it('maps every field to the right column', () => {
    const row = [
      'AIG Standby', 1225080504, 'SPC9289U', 'LV3', 'MAZDA3', 'White', 45000, 'Short Term',
      'Done', 45001, 45002, -5, 45003, null, 'loust remark',
    ];
    const [, loust] = parseWorkbook(buildWorkbook({ loust: [row] }));
    expect(loust.rows).toHaveLength(1);
    const v = loust.rows[0].values;
    expect(loust.rows[0].plate).toBe('SPC9289U');
    expect(v.parking).toBe('LV3');
    expect(v.make_model).toBe('MAZDA3');
    expect(v.colour).toBe('White');
    expect(v.ord_date).toBe('2023-03-15');
    expect(v.status).toBe('Short Term');
    expect(v.vep_install).toBe('Done');
    expect(v.contract_end_date).toBe('2023-03-16');
    expect(v.date_out).toBe('2023-03-17');
    expect(v.days_out).toBe('-5');
    expect(v.date_ready_to_return).toBe('2023-03-18');
    expect(v.remarks).toBe('loust remark');
  });
});

describe('parseWorkbook — LONG_TERM sheet (unchanged layout)', () => {
  it('maps every field to the right column', () => {
    const row = [1550321706, 'PC4760H', 'NISSAN NV350', 'White', 45000, 'LT', 45001, 'AETOS', 'ElynnGoh', 45002];
    const [, , longTerm] = parseWorkbook(buildWorkbook({ longTerm: [row] }));
    expect(longTerm.rows).toHaveLength(1);
    const v = longTerm.rows[0].values;
    expect(v.make_model).toBe('NISSAN NV350');
    expect(v.date_out).toBe('2023-03-16');
    expect(v.company).toBe('AETOS');
    expect(v.sales).toBe('ElynnGoh');
    expect(v.contract_end_date).toBe('2023-03-17');
  });
});

describe('parseWorkbook — header drift guard', () => {
  it('rejects a workbook whose columns no longer match the contract', () => {
    // Old pre-Parking layout: "Make & Model" sits at index 3.
    const oldHeader = AVAILABLE_HEADER.filter((h) => h !== 'Parking');
    expect(() => parseWorkbook(buildWorkbook({ availableHeader: oldHeader }))).toThrow(/header/i);
  });

  it('rejects the previous layout that had Parking at index 3', () => {
    const midHeader = [' ', 'OBU Unit ', 'Vehicle No.', 'Parking', ...AVAILABLE_HEADER.slice(4)];
    expect(() => parseWorkbook(buildWorkbook({ availableHeader: midHeader }))).toThrow(/parking/i);
  });
});
