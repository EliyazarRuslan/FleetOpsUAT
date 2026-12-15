import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * runCustomersImport — the Maximo rows come from the Maximo database itself.
 *
 * Pinned: the import reads only through the direct Maximo connection and
 * never the Fabric copy; when that connection is not set, half-filled or
 * failing, the import stops with the reason and nothing in the platform
 * tables is touched.
 */

const m = vi.hoisted(() => ({
  maximoQueries: [] as string[],
  platformQueries: [] as string[],
  getMaximoDbPool: vi.fn(),
  getMaxPool: vi.fn(),
  getPool: vi.fn(),
}));

vi.mock('@/lib/maximoDb', () => ({ getMaximoDbPool: m.getMaximoDbPool }));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: m.getMaxPool }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool }));

const AGREEMENTS = [
  { customer: 'C001', agreement: 'AG1', startdate: new Date(2025, 0, 1), enddate: new Date(2026, 0, 1), gb_salesmancode: 'S1' },
  { customer: 'C001', agreement: 'AG2', startdate: new Date(2025, 5, 1), enddate: new Date(2027, 0, 1), gb_salesmancode: 'S1' },
  { customer: 'C002', agreement: 'AG3', startdate: null, enddate: null, gb_salesmancode: null },
];
const CONTACTS = [{ customer: 'C001', name: 'Alpha Pte Ltd', streetaddress: '1 Road', addressline2: null, addressline3: null, city: 'Singapore', postalcode: '111111', companyphone: null, email: null }];
const LINES = [{ agreement: 'AG1', customer_code: 'C001', status: 'ACTIVE', startdate: null, enddate: null, asset_num: 'SAB1234A' }];

function maximoPool() {
  return {
    request: () => ({
      query: async (text: string) => {
        m.maximoQueries.push(text);
        if (/FROM pluspcustomer/i.test(text)) return { recordset: CONTACTS };
        if (/gb_cavehicles/i.test(text)) return { recordset: LINES };
        return { recordset: AGREEMENTS };
      },
    }),
  };
}

function platformPool() {
  const request = () => {
    const ctx = {
      input: () => ctx,
      query: async (text: string) => {
        m.platformQueries.push(text);
        return { recordset: [], rowsAffected: [0] };
      },
    };
    return ctx;
  };
  return { request };
}

async function run() {
  const { runCustomersImport } = await import('./customersImport');
  return runCustomersImport();
}

beforeEach(() => {
  m.maximoQueries.length = 0;
  m.platformQueries.length = 0;
  m.getMaximoDbPool.mockReset().mockImplementation(async () => maximoPool());
  m.getMaxPool.mockReset().mockRejectedValue(new Error('the Fabric copy must not be used'));
  m.getPool.mockReset().mockImplementation(async () => platformPool());
});

describe('runCustomersImport source', () => {
  it('reads the Maximo database, and never the Fabric copy', async () => {
    const result = await run();
    expect(result).toEqual({ status: 'OK', scanned: 2, created: 2, updated: 0, skipped: 0, agreements: 1, errors: [] });
    expect(m.maximoQueries).toHaveLength(3);
    expect(m.getMaxPool).not.toHaveBeenCalled();
  });

  it('stops when the Maximo connection is not set, without Fabric and without touching the platform tables', async () => {
    m.getMaximoDbPool.mockRejectedValue(new Error('Maximo database connection is not set (MAXIMO_DB_SERVER, MAXIMO_DB_DATABASE, MAXIMO_DB_USER, MAXIMO_DB_PASSWORD)'));
    const result = await run();
    expect(result.status).toBe('ERROR');
    expect(result.errors).toEqual(['Maximo database connection is not set (MAXIMO_DB_SERVER, MAXIMO_DB_DATABASE, MAXIMO_DB_USER, MAXIMO_DB_PASSWORD)']);
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.platformQueries).toHaveLength(0);
  });

  it('stops on half-filled settings, naming what is missing', async () => {
    m.getMaximoDbPool.mockRejectedValue(new Error('Maximo database connection is incomplete: MAXIMO_DB_USER not set'));
    const result = await run();
    expect(result.status).toBe('ERROR');
    expect(result.errors).toEqual(['Maximo database connection is incomplete: MAXIMO_DB_USER not set']);
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.platformQueries).toHaveLength(0);
  });

  it('stops when Maximo cannot be reached, without Fabric and without touching the platform tables', async () => {
    m.getMaximoDbPool.mockRejectedValue(new Error('Failed to connect to mx-db.example.test:1433'));
    const result = await run();
    expect(result.status).toBe('ERROR');
    expect(result.errors[0]).toContain('Failed to connect');
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.platformQueries).toHaveLength(0);
  });

  it('stops when a Maximo read fails, before the agreements table is cleared', async () => {
    m.getMaximoDbPool.mockImplementation(async () => ({
      request: () => ({
        query: async (text: string) => {
          if (/gb_cavehicles/i.test(text)) throw new Error("SELECT permission was denied on 'gb_cavehicles'");
          return { recordset: [] };
        },
      }),
    }));
    const result = await run();
    expect(result.status).toBe('ERROR');
    expect(result.errors[0]).toContain('permission was denied');
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.platformQueries.some((q) => /DELETE FROM fc_agreements/i.test(q))).toBe(false);
  });
});

describe('runCustomersImport Maximo reads', () => {
  it('asks only for the contacts of customers with an active agreement', async () => {
    await run();
    const contacts = m.maximoQueries.find((q) => /FROM pluspcustomer/i.test(q)) ?? '';
    expect(contacts).toMatch(/WHERE\s+customer\s+IN\s*\(/i);
  });

  it('uses one and the same active-agreement filter in all three reads', async () => {
    await run();
    const filter = "gb_entity = 'GBCR' AND status = 'ACTIVE' AND agreement NOT LIKE '%~%'";
    expect(m.maximoQueries).toHaveLength(3);
    for (const q of m.maximoQueries) {
      const plain = q.replace(/\ba\./g, '').replace(/\s+/g, ' ');
      expect(plain).toContain(filter);
    }
  });

  it('keeps every read to the GBCR entity or site', async () => {
    await run();
    for (const q of m.maximoQueries) expect(q).toMatch(/(gb_entity|siteid) = 'GBCR'/);
  });
});
