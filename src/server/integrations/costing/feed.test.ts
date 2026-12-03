import type { ConnectionPool } from 'mssql';
import { describe, expect, it, vi } from 'vitest';
import { loadCostingFeed, mapCustomerRow, mapVehicleRow, registrationYear, toRegYear } from './feed';

const NOW = new Date('2026-11-23T04:00:00Z');

describe('toRegYear (year of the registration date)', () => {
  it.each([
    ['2023-05-23', 2023], ['2023-05-23T00:00:00.000Z', 2023], ['23/05/2023', 2023],
    ['08.09.2021', 2021], ['03/04/2023', 2023], ['  2021-01-02 ', 2021], ['1980-01-01', 1980],
    ['23 May 2023', 2023], ['13 Mar 2024', 2024], ['2026-12-31', 2026],
    ['31/02/2023', null], ['2023', null], ['45069', null], ['2019/2020', null], ['1979-12-31', null],
    ['2101-01-01', null], ['', null], ['   ', null], [null, null], [undefined, null],
    ['TBC', null], ['23/05/2023 and 24/05/2023', null], [2023, null],
    // two-digit years are never given a century
    ['15-Jan-85', null], ['23-May-99', null], ['23-May-23', null], ['15 Jan 80', null], ['1-Jan-79', null],
    // a car cannot be registered in a future year
    ['2085-01-15', null], ['2027-01-01', null],
  ])('%j -> %j', (raw, expected) => expect(toRegYear(raw, NOW)).toBe(expected));

  it('uses the Singapore calendar year for "future"', () => {
    const sgNewYear = new Date('2026-12-31T17:00:00Z'); // already 1 Jan 2027 in Singapore
    expect(toRegYear('2027-01-01', sgNewYear)).toBe(2027);
  });

  it('never reads a Date object (its year is ambiguous at a year boundary)', () => {
    expect(toRegYear(new Date('2023-05-23'), NOW)).toBeNull();
    expect(toRegYear(new Date('invalid'), NOW)).toBeNull();
  });
});

describe('registrationYear (ORD date first, then registration date)', () => {
  it.each([
    ['2021-03-01', null, 2021], ['2021-03-01', '', 2021], [null, '2019-07-01', 2019],
    ['TBC', '2019-07-01', 2019], ['2021-03-01', '15/08/2021', 2021],
    ['2021-03-01', '2019-07-01', null], [null, null, null], ['TBC', 'n/a', null],
  ])('ord %j, reg %j -> %j', (ord, reg, expected) => expect(registrationYear(ord, reg, NOW)).toBe(expected));
});

const map = (row: Parameters<typeof mapVehicleRow>[0]) => mapVehicleRow(row, NOW);

const vehicleBase = {
  vehicle_no: ' snl451c ', source_tab: 'AVAILABLE', category: 'Conti', status: 'Available',
  va_make_model: 'BMW 318i', fl_model: 'B.M.W. / 318I LCI ALED', ord_date: null, reg_date: '2023-05-23',
  colour: 'Blue', mileage: '31,200', contract_end_date: null, date_ready_to_return: '', parking: 'TPY',
};

describe('mapVehicleRow', () => {
  it('prefers the fleet listing model and tidies the plate', () => {
    expect(map(vehicleBase)).toMatchObject({
      plate: 'SNL451C', sourceTab: 'AVAILABLE', makeModel: 'B.M.W. / 318I LCI ALED', regYear: 2023,
      dateReadyToReturn: null, parking: 'TPY',
    });
  });
  it('falls back to the availability model and null year when the fleet listing has no row', () => {
    expect(map({ ...vehicleBase, fl_model: null, reg_date: null }))
      .toMatchObject({ makeModel: 'BMW 318i', regYear: null, regDate: null });
  });
  it('drops rows with no usable plate or an unknown tab', () => {
    expect(map({ ...vehicleBase, vehicle_no: '  ' })).toBeNull();
    expect(map({ ...vehicleBase, source_tab: 'ARCHIVE' })).toBeNull();
  });
  it('keeps inner spaces in the plate (only trims and upper-cases)', () => {
    expect(map({ ...vehicleBase, vehicle_no: ' snb 7018 c ' })?.plate).toBe('SNB 7018 C');
  });
  it('derives regYear from reg_date when there is no ORD date', () => {
    expect(map({ ...vehicleBase, reg_date: '2023-01-10' })?.regYear).toBe(2023);
  });
  it('derives regYear from the ORD date when the fleet listing has no registration date', () => {
    expect(map({ ...vehicleBase, ord_date: '2019-11-28', reg_date: null })).toMatchObject({ regYear: 2019, regDate: null });
  });
  it('nulls regYear when the ORD date and registration date name different years', () => {
    expect(map({ ...vehicleBase, ord_date: '2019-11-28', reg_date: '2023-05-23' })?.regYear).toBeNull();
  });
  it('keeps regDate text but nulls regYear when the date is unreadable', () => {
    expect(map({ ...vehicleBase, reg_date: ' 2019/2020 ' })).toMatchObject({ regDate: '2019/2020', regYear: null });
  });
  it.each([
    ['Unknown', 'BMW 318i'], [' UNKNOWN ', 'BMW 318i'], ['unknown', 'BMW 318i'],
    ['', 'BMW 318i'], [null, 'BMW 318i'],
  ])('fleet model %j falls back to the register model', (fl, expected) => {
    expect(map({ ...vehicleBase, fl_model: fl })?.makeModel).toBe(expected);
  });
  it.each([[null], [''], [' unknown ']])('makeModel is null when the register model is %j and fleet model is Unknown', (va) => {
    expect(map({ ...vehicleBase, fl_model: 'Unknown', va_make_model: va })?.makeModel).toBeNull();
  });
  it('keeps a real fleet model over the register model', () => {
    expect(map({ ...vehicleBase, fl_model: 'Unknown Soldier 3', va_make_model: 'X' })?.makeModel).toBe('Unknown Soldier 3');
  });
  it('emits regDate as stored, trimmed', () => {
    expect(map({ ...vehicleBase, reg_date: ' 23/05/2023 ' })?.regDate).toBe('23/05/2023');
  });
  it('turns whitespace-only strings into null for every nullable field', () => {
    const blank = '   ';
    expect(map({
      ...vehicleBase, category: blank, status: blank, va_make_model: blank, fl_model: blank,
      ord_date: blank, reg_date: blank, colour: blank, mileage: blank, contract_end_date: blank,
      date_ready_to_return: blank, parking: blank,
    })).toEqual({
      plate: 'SNL451C', sourceTab: 'AVAILABLE', category: null, status: null, makeModel: null,
      regYear: null, regDate: null, colour: null, mileage: null, contractEndDate: null,
      dateReadyToReturn: null, parking: null,
    });
  });
  it('falls back to the availability model when the fleet listing model is blank', () => {
    expect(map({ ...vehicleBase, fl_model: '  ' })?.makeModel).toBe('BMW 318i');
  });
  it('does not truncate long values', () => {
    const long = 'x'.repeat(300);
    expect(map({ ...vehicleBase, fl_model: long })?.makeModel).toBe(long);
  });
});

const customerBase = { customer_code: ' C001 ', customer_name: 'Customer A', address: '', phone: '6123', email: null, salesman: 'TAN' };

describe('mapCustomerRow', () => {
  it('maps and trims', () => {
    expect(mapCustomerRow(customerBase))
      .toEqual({ code: 'C001', name: 'Customer A', address: null, phone: '6123', email: null, salesman: 'TAN' });
  });
  it('drops rows without a code or name', () => {
    expect(mapCustomerRow({ ...customerBase, customer_code: '' })).toBeNull();
    expect(mapCustomerRow({ ...customerBase, customer_name: '  ' })).toBeNull();
    expect(mapCustomerRow({ ...customerBase, customer_name: null })).toBeNull();
  });
  it('turns whitespace-only optional fields into null', () => {
    expect(mapCustomerRow({ ...customerBase, address: ' ', phone: ' ', email: ' ', salesman: ' ' }))
      .toEqual({ code: 'C001', name: 'Customer A', address: null, phone: null, email: null, salesman: null });
  });
});

describe('loadCostingFeed', () => {
  const makePool = (vehicles: unknown[], customers: unknown[]) => {
    const query = vi.fn()
      .mockResolvedValueOnce({ recordset: vehicles })
      .mockResolvedValueOnce({ recordset: customers });
    const request = vi.fn(() => ({ query }));
    return { pool: { request } as unknown as ConnectionPool, query, request };
  };

  it('runs the two read-only selects and maps the rows, dropping unusable ones', async () => {
    const { pool, query } = makePool(
      [vehicleBase, { ...vehicleBase, vehicle_no: '' }],
      [customerBase, { ...customerBase, customer_code: null }],
    );
    const feed = await loadCostingFeed(pool, new Date('2026-11-23T10:00:00+08:00'));
    expect(feed.generatedAt).toBe('2026-11-23T02:00:00.000Z');
    expect(feed.vehicles).toHaveLength(1);
    expect(feed.vehicles[0].plate).toBe('SNL451C');
    expect(feed.customers).toEqual([
      { code: 'C001', name: 'Customer A', address: null, phone: '6123', email: null, salesman: 'TAN' },
    ]);
    expect(query).toHaveBeenCalledTimes(2);
    for (const [text] of query.mock.calls) {
      expect(text).toMatch(/^\s*SELECT/i);
      expect(text).not.toMatch(/\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER)\b/i);
    }
    expect(query.mock.calls[0][0]).toContain('fc_vehicle_availability');
    expect(query.mock.calls[0][0]).toContain('va.ord_date');
    expect(query.mock.calls[1][0]).toContain('fc_customers');
  });

  it('asks for the company_phone fallback when phone is blank', async () => {
    const { pool, query } = makePool([], []);
    await loadCostingFeed(pool, new Date(0));
    expect(query.mock.calls[1][0]).toContain('company_phone');
    expect(query.mock.calls[1][0]).toContain('AS phone');
  });

  it('returns empty lists when there are no rows', async () => {
    const { pool } = makePool([], []);
    const feed = await loadCostingFeed(pool, new Date(0));
    expect(feed).toEqual({ generatedAt: '1970-01-01T00:00:00.000Z', vehicles: [], customers: [] });
  });
});
