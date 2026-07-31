import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Plate resolution across the two vehicle masters. The behaviour worth pinning
 * is the merge precedence and — because every entry point awaits this before
 * the Promise.allSettled fan-out — that one unreachable master degrades rather
 * than taking the whole timeline down.
 */

const m = vi.hoisted(() => ({ queries: [] as { sql: string; resolve: unknown }[] }));

vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const ctx = {
        input: () => ctx,
        query: async (text: string) => {
          const match = m.queries.find((q) => text.includes(q.sql));
          if (!match) return { recordset: [] };
          if (match.resolve instanceof Error) throw match.resolve;
          return { recordset: match.resolve };
        },
      };
      return ctx;
    },
  })),
  sql: { NVarChar: () => 'NVarChar' },
}));

import { resolveVehicle, suggestVehicles } from './vehicle';

const CANONICAL = 'FROM vehicles';
const LEGACY = 'FROM fc_fleet_listing';

function canonicalRow(over: Record<string, unknown> = {}) {
  return {
    id: 'veh_1', vehicle_number: 'SGX1234A', model: 'Hiace',
    cce_owner: 'Sam', customer_name: 'ACME', status_code: 'AVAILABLE', ...over,
  };
}

function legacyRow(over: Record<string, unknown> = {}) {
  return {
    vehicle_no: 'SGX1234A', model: 'Hiace (legacy)',
    cce_customer: 'Legacy Sam', customer_name: 'Legacy Co', ...over,
  };
}

beforeEach(() => {
  m.queries.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('resolveVehicle', () => {
  it('normalises the plate before looking it up', async () => {
    m.queries.push({ sql: CANONICAL, resolve: [canonicalRow()] }, { sql: LEGACY, resolve: [] });

    const { ref } = await resolveVehicle('  sgx 1234a ');

    expect(ref.vehicleNumber).toBe('SGX1234A');
  });

  it('prefers the canonical master field by field', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: [canonicalRow()] },
      { sql: LEGACY, resolve: [legacyRow()] },
    );

    const { ref, summary } = await resolveVehicle('SGX1234A');

    expect(ref.vehicleId).toBe('veh_1');
    expect(summary).toEqual({
      vehicleNumber: 'SGX1234A', model: 'Hiace', company: 'ACME',
      cceOwner: 'Sam', status: 'AVAILABLE',
    });
  });

  it('fills gaps in the canonical row from the legacy listing', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: [canonicalRow({ model: null, customer_name: null })] },
      { sql: LEGACY, resolve: [legacyRow()] },
    );

    const { summary } = await resolveVehicle('SGX1234A');

    expect(summary?.model).toBe('Hiace (legacy)');
    expect(summary?.company).toBe('Legacy Co');
  });

  it('resolves a legacy-only plate with no canonical cuid', async () => {
    m.queries.push({ sql: CANONICAL, resolve: [] }, { sql: LEGACY, resolve: [legacyRow()] });

    const { ref, summary } = await resolveVehicle('SGX1234A');

    expect(ref.vehicleId).toBeNull();
    expect(summary?.cceOwner).toBe('Legacy Sam');
    expect(summary?.status).toBeNull();
  });

  it('returns a null summary for a plate neither master knows', async () => {
    m.queries.push({ sql: CANONICAL, resolve: [] }, { sql: LEGACY, resolve: [] });

    const { ref, summary } = await resolveVehicle('SGOLD9Z');

    expect(summary).toBeNull();
    expect(ref).toEqual({ vehicleNumber: 'SGOLD9Z', vehicleId: null });
  });

  it('degrades to the legacy listing when the canonical master is unreachable', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: new Error('vehicles unavailable') },
      { sql: LEGACY, resolve: [legacyRow()] },
    );

    const { ref, summary } = await resolveVehicle('SGX1234A');

    // The plate-keyed sources only need vehicleNumber, so the timeline lives.
    expect(ref.vehicleNumber).toBe('SGX1234A');
    expect(ref.vehicleId).toBeNull();
    expect(summary?.model).toBe('Hiace (legacy)');
    expect(console.error).toHaveBeenCalled();
  });

  it('degrades to the canonical master when the legacy listing is unreachable', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: [canonicalRow()] },
      { sql: LEGACY, resolve: new Error('fc_fleet_listing missing') },
    );

    const { ref, summary } = await resolveVehicle('SGX1234A');

    expect(ref.vehicleId).toBe('veh_1');
    expect(summary?.model).toBe('Hiace');
  });

  it('still resolves the plate when BOTH masters are unreachable', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: new Error('down') },
      { sql: LEGACY, resolve: new Error('down') },
    );

    await expect(resolveVehicle('SGX1234A')).resolves.toEqual({
      ref: { vehicleNumber: 'SGX1234A', vehicleId: null },
      summary: null,
    });
  });
});

describe('suggestVehicles', () => {
  it('does not scan on a query shorter than two characters', async () => {
    m.queries.push({ sql: CANONICAL, resolve: [canonicalRow()] });

    expect(await suggestVehicles('')).toEqual([]);
    expect(await suggestVehicles('S')).toEqual([]);
  });

  it('merges both masters and de-duplicates a shared plate', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: [{ vehicle_number: 'SGX1234A', model: 'Hiace' }] },
      { sql: LEGACY, resolve: [{ vehicle_no: 'SGX1234A', model: 'Stale' }] },
    );

    const results = await suggestVehicles('SGX');

    expect(results).toEqual([{ vehicleNumber: 'SGX1234A', model: 'Hiace' }]);
  });

  it('takes a model from the legacy listing when the canonical row lacks one', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: [{ vehicle_number: 'SGX1234A', model: null }] },
      { sql: LEGACY, resolve: [{ vehicle_no: 'SGX1234A', model: 'Hiace' }] },
    );

    expect(await suggestVehicles('SGX')).toEqual([{ vehicleNumber: 'SGX1234A', model: 'Hiace' }]);
  });

  it('ranks prefix matches above contains-matches', async () => {
    m.queries.push(
      {
        sql: CANONICAL,
        resolve: [
          { vehicle_number: 'AAASGX9', model: null },
          { vehicle_number: 'SGX0001', model: null },
        ],
      },
      { sql: LEGACY, resolve: [] },
    );

    const results = await suggestVehicles('SGX');

    expect(results.map((r) => r.vehicleNumber)).toEqual(['SGX0001', 'AAASGX9']);
  });

  it('still suggests from one master when the other is unreachable', async () => {
    m.queries.push(
      { sql: CANONICAL, resolve: new Error('down') },
      { sql: LEGACY, resolve: [{ vehicle_no: 'SGX1234A', model: 'Hiace' }] },
    );

    expect(await suggestVehicles('SGX')).toEqual([{ vehicleNumber: 'SGX1234A', model: 'Hiace' }]);
    expect(console.error).toHaveBeenCalled();
  });
});
