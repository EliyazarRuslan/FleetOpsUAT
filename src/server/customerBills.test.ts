import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── transactional mock harness (mirrors workflow/engine.test.ts) ────────────
// customerBills.ts calls `new sql.Transaction(pool)` and `new sql.Request(tx)`
// directly, so `sql.Transaction`/`sql.Request` must be mocked as constructors
// (vi.fn().mockImplementation(...)), not just `getPool()`.

const m = vi.hoisted(() => ({
  getPool: vi.fn(async () => ({})),
  getReadPool: vi.fn(async () => ({})),
}));

/** Mutable per-test DB state driven by the query dispatcher below. */
const state = {
  billStatus: 'DRAFT',
  sourceCustomer: 'C1',
  sourceAmount: 150,
  chargeStatus: 'DRAFT',
  claimEligible: true,
  insertedLines: [] as Record<string, unknown>[],
  queries: [] as { text: string; inputs: Record<string, unknown> }[],
};

/**
 * Text-dispatching fake for `request().input(...).query(...)`. Ordering
 * matters: the CR-01 locked eligibility read mentions BOTH fc_customer_claims
 * and fc_customer_bill_lines (inside NOT EXISTS), so the claims branch must be
 * matched first.
 */
function dispatch(text: string, inputs: Record<string, unknown>) {
  if (text.includes('FROM fc_customer_claims')) {
    return {
      recordset: state.claimEligible ? [{ id: 'CLM-X', status: 'APPROVED', customer_code: state.sourceCustomer, amount: state.sourceAmount, category: 'TOWING', claim_ref: 'CLM-1' }] : [],
      rowsAffected: [state.claimEligible ? 1 : 0],
    };
  }
  if (text.includes('FROM fc_customer_charges')) return { recordset: [{ id: 'CHG-X', status: state.chargeStatus, customer_code: state.sourceCustomer, amount: state.sourceAmount, description: 'Charge', claim_id: null }], rowsAffected: [1] };
  if (text.includes('SELECT TOP 1 l.id')) return { recordset: state.insertedLines.filter(l => (inputs.claimId && l.claimId === inputs.claimId) || (inputs.chargeId && l.chargeId === inputs.chargeId)), rowsAffected: [0] };
  if (text.includes('INSERT INTO fc_customer_bill_lines')) {
    state.insertedLines.push({ ...inputs });
    return { recordset: [], rowsAffected: [1] };
  }
  if (text.includes('WHERE bill_id = @billId')) {
    // loadLines — reflect whatever has been inserted so far.
    return {
      recordset: state.insertedLines.map((l, i) => ({
        id: i + 1,
        bill_id: l.billId,
        source_kind: l.sourceKind,
        claim_id: l.claimId,
        charge_id: l.chargeId,
        description: l.description,
        quantity: l.quantity,
        unit_price: l.unitPrice,
        total_price: l.totalPrice,
        sort_order: l.sortOrder,
        created_at: null,
      })),
      rowsAffected: [state.insertedLines.length],
    };
  }
  if (text.includes('FROM fc_customer_bills') && text.includes('WHERE id = @id')) {
    return { recordset: [{ status: state.billStatus, customer_code: 'C1' }], rowsAffected: [1] };
  }
  if (text.includes('UPDATE fc_customer_bills')) {
    return { recordset: [], rowsAffected: [1] };
  }
  if (text.includes('INSERT INTO fc_customer_bills')) return { recordset: [{ id: 1 }], rowsAffected: [1] };
  if (text.includes('COUNT')) return { recordset: [{ cnt: 0 }], rowsAffected: [1] };
  return { recordset: [], rowsAffected: [0] };
}

function makeRequest() {
  const inputs: Record<string, unknown> = {};
  const req = {
    input: vi.fn((name: string, _type: unknown, value: unknown) => {
      inputs[name] = value;
      return req;
    }),
    query: vi.fn(async (text: string) => {
      state.queries.push({ text, inputs });
      return dispatch(text, inputs);
    }),
  };
  return req;
}

function makeTx() {
  return {
    begin: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
  };
}

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getReadPool,
  sql: {
    Int: 'Int',
    MAX: 'MAX',
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Decimal: () => 'Decimal',
    DateTime2: 'DateTime2',
    // NOTE: must be `function`, not an arrow function — invoked as
    // constructors (`new sql.Transaction(pool)` / `new sql.Request(tx)`).
    Transaction: vi.fn().mockImplementation(function TransactionImpl() {
      return makeTx();
    }),
    Request: vi.fn().mockImplementation(function RequestImpl() {
      return makeRequest();
    }),
  },
}));

const claimsMock = vi.hoisted(() => ({
  getClaimById: vi.fn(),
  promoteClaimToCharge: vi.fn(),
}));
vi.mock('@/server/customerClaims', () => claimsMock);

vi.mock('@/server/customerCharges', () => ({ insertCharge: vi.fn() }));

vi.mock('@/server/workflow', () => ({
  getInstanceForObject: vi.fn(),
  startInstance: vi.fn(),
}));

import { sql } from '@/lib/db';
import { startInstance } from '@/server/workflow';
import { addLinesFromClaims, createBill, submitBill } from './customerBills';

const sqlMock = sql as unknown as {
  Transaction: ReturnType<typeof vi.fn>;
  Request: ReturnType<typeof vi.fn>;
};

const approvedClaim = {
  id: 'CLM-X',
  claimRef: 'CLM-20260712-0001',
  status: 'APPROVED',
  category: 'TOWING',
  amount: 150,
};

let fakeTx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.resetAllMocks();
  state.billStatus = 'DRAFT';
  state.sourceCustomer = 'C1';
  state.sourceAmount = 150;
  state.chargeStatus = 'DRAFT';
  m.getPool.mockResolvedValue({ request: makeRequest } as never);
  state.claimEligible = true;
  state.insertedLines = [];
  state.queries = [];
  fakeTx = makeTx();
  // Must be `function`, not an arrow function — see NOTE above.
  sqlMock.Transaction.mockImplementation(function TransactionImpl() {
    return fakeTx;
  });
  sqlMock.Request.mockImplementation(function RequestImpl() {
    return makeRequest();
  });
  claimsMock.getClaimById.mockResolvedValue(approvedClaim);
});

describe('addLinesFromClaims (CR-01 double-billing guard)', () => {
  it('collapses duplicate claim ids in one call to a single line', async () => {
    await addLinesFromClaims(1, ['CLM-X', 'CLM-X'], 7);

    const inserts = state.queries.filter((q) =>
      q.text.includes('INSERT INTO fc_customer_bill_lines'),
    );
    expect(inserts).toHaveLength(1);
    expect(claimsMock.getClaimById).not.toHaveBeenCalled();
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
    expect(fakeTx.rollback).not.toHaveBeenCalled();
  });

  it('rejects a claim already attached to an active bill and rolls back', async () => {
    state.claimEligible = false; // locked NOT EXISTS probe returns zero rows

    await expect(addLinesFromClaims(1, ['CLM-X'], 7)).rejects.toThrow(
      /not APPROVED or is already attached to an active bill/,
    );

    expect(state.insertedLines).toHaveLength(0);
    expect(fakeTx.rollback).toHaveBeenCalled();
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });

  it('evaluates eligibility under UPDLOCK with a NOT EXISTS guard scoped to active bills', async () => {
    await addLinesFromClaims(1, ['CLM-X'], 7);

    const locked = state.queries.find((q) => q.text.includes('FROM fc_customer_claims'));
    expect(locked).toBeDefined();
    expect(locked?.text).toContain('UPDLOCK');
    const membership = state.queries.find(q => q.text.includes('SELECT TOP 1 l.id'));
    expect(membership).toBeDefined();
    expect(membership?.text).toContain(`b.status NOT IN ('REJECTED', 'CANCELLED')`);
    expect(locked?.inputs).toMatchObject({ sourceId: 'CLM-X' });
  });
});

const billInput = { customerCode: 'C1', customerName: 'Customer', lines: [{ sourceKind: 'CLAIM' as const, claimId: 'CLM-X', description: 'Tampered', quantity: 99, unitPrice: 0.01 }] };
it('creation rejects already reserved sources', async () => {
  state.claimEligible = false;
  await expect(createBill(billInput, 7)).rejects.toThrow(/already attached/);
  expect(fakeTx.commit).not.toHaveBeenCalled();
});
it('creation derives source quantity and amount on the server', async () => {
  await createBill(billInput, 7);
  expect(state.insertedLines[0]).toMatchObject({ quantity: 1, unitPrice: 150, totalPrice: 150 });
});
it('creation and attachment reject another customer source', async () => {
  state.sourceCustomer = 'OTHER';
  await expect(createBill(billInput, 7)).rejects.toThrow(/customer/);
  await expect(addLinesFromClaims(1, ['CLM-X'], 7)).rejects.toThrow(/customer/);
});
it('attachment retains a header update lock before reading sources', async () => {
  await addLinesFromClaims(1, ['CLM-X'], 7);
  expect(state.queries[0].text).toMatch(/fc_customer_bills[\s\S]*WITH \(UPDLOCK, HOLDLOCK\)/);
});
it('workflow startup failure is returned without a committed submission', async () => {
  vi.mocked(startInstance).mockResolvedValue({ success: false, error: 'unavailable' });
  await expect(submitBill(1, 7)).rejects.toThrow(/unavailable/);
  expect(state.queries.some(q => q.text.includes('UPDATE fc_customer_bills'))).toBe(false);
});

it('a second creation cannot reserve the same approved claim', async () => {
  await createBill(billInput, 7);
  await expect(createBill(billInput, 7)).rejects.toThrow(/already attached/);
  expect(state.insertedLines).toHaveLength(1);
});
it('duplicate source lines in one creation are rejected before insertion', async () => {
  await expect(createBill({ ...billInput, lines: [...billInput.lines, ...billInput.lines] }, 7)).rejects.toThrow(/already attached/);
  expect(state.insertedLines).toHaveLength(0);
});
it('charge amounts are authoritative and cannot be billed twice', async () => {
  const input = { ...billInput, lines: [{ sourceKind: 'CHARGE' as const, chargeId: 'CHG-X', description: 'Changed', quantity: 10, unitPrice: 1 }] };
  await createBill(input, 7);
  expect(state.insertedLines[0]).toMatchObject({ quantity: 1, unitPrice: 150, chargeId: 'CHG-X' });
  await expect(createBill(input, 7)).rejects.toThrow(/already attached/);
});
it.each(['SENT', 'PAID', 'WAIVED', 'DISPUTED'])('rejects %s charges', async status => {
  state.chargeStatus = status;
  await expect(createBill({ ...billInput, lines: [{ sourceKind: 'CHARGE', chargeId: 'CHG-X', description: 'Charge', quantity: 1, unitPrice: 1 }] }, 7)).rejects.toThrow(/not DRAFT/);
});
it('retry repairs a legacy submitted bill through idempotent workflow start', async () => {
  state.billStatus = 'SUBMITTED';
  vi.mocked(startInstance).mockResolvedValue({ success: true });
  await submitBill(1, 7);
  expect(startInstance).toHaveBeenCalledWith({ objectType: 'CUSTOMER_BILL', objectId: '1', initiatedBy: 7 });
});
it('attachment rejects an already submitted header without reading sources', async () => {
  state.billStatus = 'SUBMITTED';
  await expect(addLinesFromClaims(1, ['CLM-X'], 7)).rejects.toThrow(/DRAFT/);
  expect(state.queries.some(q => q.text.includes('FROM fc_customer_claims'))).toBe(false);
});
it('rejects differently cased references resolving to the same source row', async () => {
  await expect(createBill({ ...billInput, lines: [billInput.lines[0], { ...billInput.lines[0], claimId: 'clm-x' }] }, 7)).rejects.toThrow(/already attached/);
  expect(state.insertedLines).toHaveLength(0);
});
