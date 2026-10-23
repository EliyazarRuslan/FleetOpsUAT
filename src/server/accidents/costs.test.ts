import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, db, onSql, resetDb } from './__fixtures__/fakeDb';
import { addCost, deleteCost, listCosts, shapeTotals, updateCost } from './costs';
import { AccidentError } from './errors';

const actor = { userId: 3 };
const EVENT = /INSERT INTO fc_accident_events/;
const line = { costType: 'REPAIR', claimType: 'OD', payer: 'INSURER', amount: '1,200.50' } as const;

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));

beforeEach(() => {
  resetDb();
  onSql(/FROM fc_accident_cases WITH \(UPDLOCK\)/, [{ id: 'a1' }]);
});

describe('addCost', () => {
  it('inserts a DECIMAL(12,2) line and a COST event in one transaction', async () => {
    const out = await addCost('a1', { ...line }, actor);
    const insert = callsMatching(/INSERT INTO fc_accident_costs/)[0];
    expect(insert.tx).toBe(true);
    expect(insert.inputs).toMatchObject({ id: out.id, case_id: 'a1', cost_type: 'REPAIR', claim_type: 'OD', payer: 'INSURER', amount: '1200.50', created_by: 3 });
    expect(insert.sql).toContain('@amount');
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ kind: 'COST', from_value: null, to_value: 'REPAIR · OD · INSURER · 1200.50' });
    expect(db.commits).toBe(1);
  });

  it('refuses an unknown case and invalid lines', async () => {
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK\)/, []);
    expect(await code(addCost('nope', { ...line }, actor))).toBe('NOT_FOUND');
    expect(await code(addCost('a1', { ...line, amount: '-3' }, actor))).toBe('INVALID');
  });
});

describe('updateCost / deleteCost', () => {
  const existing = { case_id: 'a1', cost_type: 'REPAIR', claim_type: 'OD', payer: 'INSURER', amount: '100.00', invoice_no: null, note: null };

  it('updates only the given fields and logs from → to', async () => {
    onSql(/FROM fc_accident_costs WITH \(UPDLOCK\)/, [existing]);
    await updateCost('k1', { amount: 150, payer: 'CUSTOMER' }, actor);
    const upd = callsMatching(/UPDATE fc_accident_costs SET/)[0];
    expect(upd.sql).toContain('amount = @amount');
    expect(upd.sql).toContain('payer = @payer');
    expect(upd.sql).not.toContain('cost_type =');
    expect(upd.inputs).toMatchObject({ amount: '150.00', payer: 'CUSTOMER', updated_by: 3 });
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({
      from_value: 'REPAIR · OD · INSURER · 100.00', to_value: 'REPAIR · OD · CUSTOMER · 150.00',
    });
  });

  it('soft-deletes and logs the removed line', async () => {
    onSql(/FROM fc_accident_costs WITH \(UPDLOCK\)/, [existing]);
    await deleteCost('k1', actor);
    expect(callsMatching(/UPDATE fc_accident_costs SET deleted_at = GETDATE\(\), deleted_by = @by/)).toHaveLength(1);
    expect(callsMatching(/DELETE/)).toHaveLength(0);
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ from_value: 'REPAIR · OD · INSURER · 100.00', to_value: null });
  });

  it('a deleted / unknown line is NOT_FOUND', async () => {
    onSql(/FROM fc_accident_costs WITH \(UPDLOCK\)/, []);
    expect(await code(updateCost('k1', { amount: 1 }, actor))).toBe('NOT_FOUND');
    expect(await code(deleteCost('k1', actor))).toBe('NOT_FOUND');
    expect(await code(updateCost('k1', {}, actor))).toBe('INVALID');
  });
});

describe('listCosts', () => {
  it('returns lines, exact decimal totals by claim type / payer, and legacy excess lines', async () => {
    onSql(/FROM fc_accident_costs\s+WHERE case_id = @case_id AND deleted_at IS NULL\s+ORDER BY/, [
      { id: 'k1', cost_type: 'REPAIR', claim_type: 'OD', payer: 'INSURER', amount: '1200.50', invoice_no: 'INV-1', note: null, created_by: 3, created_at: new Date(0) },
    ]);
    onSql(/GROUPING SETS/, [
      { claim_type: 'OD', payer: null, g_claim: 0, g_payer: 1, total: '1200.50' },
      { claim_type: null, payer: 'INSURER', g_claim: 1, g_payer: 0, total: '1200.50' },
      { claim_type: null, payer: null, g_claim: 1, g_payer: 1, total: '1200.50' },
    ]);
    onSql(/SELECT excess_amount/, [{ excess_amount: 'pending libility', tm_excess: '$500' }]);
    const out = await listCosts('a1');
    expect(out.lines).toEqual([{ id: 'k1', costType: 'REPAIR', claimType: 'OD', payer: 'INSURER', amount: '1200.50', invoiceNo: 'INV-1', note: null, createdBy: 3, createdAt: new Date(0) }]);
    expect(out.totals).toEqual({ total: '1200.50', byClaimType: { OD: '1200.50' }, byPayer: { INSURER: '1200.50' } });
    expect(out.legacy.map((l) => l.amount)).toEqual([null, '500.00']);
    expect(callsMatching(/GROUPING SETS/)[0].sql).toMatch(/CONVERT\(VARCHAR\(20\), SUM\(amount\)\)/);
  });
});

describe('shapeTotals', () => {
  it('is 0.00 with no lines (SQL returns a NULL grand total)', () => {
    expect(shapeTotals([])).toEqual({ total: '0.00', byClaimType: {}, byPayer: {} });
    expect(shapeTotals([{ claim_type: null, payer: null, g_claim: 1, g_payer: 1, total: null }]).total).toBe('0.00');
  });
});
