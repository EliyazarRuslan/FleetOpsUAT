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
      recordset: state.claimEligible ? [{ status: 'APPROVED' }] : [],
      rowsAffected: [state.claimEligible ? 1 : 0],
    };
  }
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
  if (text.includes('SELECT status FROM fc_customer_bills')) {
    return { recordset: [{ status: state.billStatus }], rowsAffected: [1] };
  }
  if (text.includes('UPDATE fc_customer_bills')) {
    return { recordset: [], rowsAffected: [1] };
  }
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
import { addLinesFromClaims } from './customerBills';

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
    expect(claimsMock.getClaimById).toHaveBeenCalledTimes(1);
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
    expect(locked?.text).toContain('NOT EXISTS');
    expect(locked?.text).toContain(`b.status NOT IN ('REJECTED', 'CANCELLED')`);
    expect(locked?.inputs).toMatchObject({ claimId: 'CLM-X' });
  });
});
