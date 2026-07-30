import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the finance API surface — vouchers, customer
 * charges/claims/bills, incentives and quotations.
 *
 * These routes gate through {@link import('@/server/accessControl')}
 * (`requireModuleView` / `requireModuleCreate` / `requireModuleAction`), each of
 * which throws `AuthError(401)` / `AuthError(403)`. All three are wired to one
 * mock handed to the harness as its `requireRole` handle, so the `role` gate
 * scenarios drive them: reject anonymous with 401, reject the wrong role with
 * 403, admit the authorized caller and super_admin.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }

  // One row satisfies every lookup in this surface: the voucher action routes
  // read type/status before their permission check, so an empty recordset would
  // 404 ahead of the gate we are asserting on.
  const row = {
    id: 'X1',
    type: 'RECOVERY',
    status: 'ISSUED',
    notes: null,
    amount: 100,
    tax_amount: 0,
    customer_code: 'C1',
    description: null,
    charge_ref: 'CC-1',
    quotation_ref: 'QT-1',
    total: 1,
    item_count: 0,
  };

  const makeRequest = () => {
    const ctx: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
      input: vi.fn(() => ctx),
      query: vi.fn(async () => ({ recordset: [row], rowsAffected: [1] })),
    };
    return ctx;
  };
  const makePool = () => ({
    request: vi.fn(makeRequest),
    transaction: vi.fn(() => ({
      begin: vi.fn(async () => {}),
      commit: vi.fn(async () => {}),
      rollback: vi.fn(async () => {}),
      request: vi.fn(makeRequest),
    })),
  });

  const sqlType = (name: string) => Object.assign(() => name, {});
  const sqlMock = {
    NVarChar: sqlType('NVarChar'),
    VarChar: sqlType('VarChar'),
    Decimal: sqlType('Decimal'),
    Int: 'Int',
    DateTime2: 'DateTime2',
    Date: 'Date',
    MAX: 'MAX',
  };

  return {
    AuthError,
    makePool,
    sqlMock,
    getUserFromRequest: vi.fn(),
    /** Stands in for all three accessControl helpers plus `requireRole`. */
    gate: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.gate,
  AuthError: m.AuthError,
}));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.gate,
  requireModuleCreate: m.gate,
  requireModuleAction: m.gate,
}));
vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => m.makePool()),
  getReadPool: vi.fn(async () => m.makePool()),
  sql: m.sqlMock,
}));
vi.mock('@/lib/platformdb', () => ({
  getPlatformPool: vi.fn(async () => m.makePool()),
  sql: m.sqlMock,
}));
vi.mock('@/server/db', () => ({
  db: {
    breakdownCase: { findUnique: vi.fn(async () => null) },
    replacementAssignment: { findFirst: vi.fn(async () => null) },
    workshopJob: { findUnique: vi.fn(async () => null) },
  },
  getDb: () => ({ workshopJob: { findUnique: vi.fn(async () => null) } }),
}));
vi.mock('@/server/customerClaims', () => ({
  listClaims: vi.fn(async () => []),
  getClaimById: vi.fn(async () => null),
  approveClaim: vi.fn(async () => {}),
  rejectClaim: vi.fn(async () => {}),
  promoteClaimToCharge: vi.fn(async () => ({ chargeId: 'CH1' })),
}));
vi.mock('@/server/customerBills', () => ({
  listBills: vi.fn(async () => []),
  createBill: vi.fn(async () => 1),
  getBillById: vi.fn(async () => null),
  addLinesFromClaims: vi.fn(async () => {}),
  submitBill: vi.fn(async () => {}),
  markBillBilled: vi.fn(async () => {}),
  markBillPaid: vi.fn(async () => {}),
}));
vi.mock('@/server/incentives', () => ({
  listLedger: vi.fn(async () => []),
  getIncentiveSummary: vi.fn(async () => ({})),
  approveIncentive: vi.fn(async () => ({ success: true, data: {} })),
  rejectIncentive: vi.fn(async () => ({ success: true, data: {} })),
  markIncentivePaid: vi.fn(async () => ({ success: true, data: {} })),
}));
vi.mock('@/server/quotationPortal', () => ({
  mintQuotationToken: vi.fn(async () => ({ url: 'https://example.test/q/t' })),
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn(async () => {}) }));

import { GET as vouchersGet, POST as vouchersPost } from '../vouchers/route';
import { GET as voucherPrintGet } from '../vouchers/[id]/route';
import { POST as voucherSend } from '../vouchers/[id]/send/route';
import { POST as voucherRedeem } from '../vouchers/[id]/redeem/route';
import { POST as voucherVoid } from '../vouchers/[id]/void/route';
import { GET as chargesGet, POST as chargesPost } from '../customer-charges/route';
import { GET as chargeGet, PATCH as chargePatch } from '../customer-charges/[id]/route';
import { POST as chargeSend } from '../customer-charges/[id]/send/route';
import { POST as chargePaid } from '../customer-charges/[id]/paid/route';
import { POST as chargeWaive } from '../customer-charges/[id]/waive/route';
import { POST as chargeDispute } from '../customer-charges/[id]/dispute/route';
import { GET as claimsGet } from '../customer-claims/route';
import { GET as claimGet } from '../customer-claims/[id]/route';
import { POST as claimApprove } from '../customer-claims/[id]/approve/route';
import { POST as claimReject } from '../customer-claims/[id]/reject/route';
import { POST as claimPromote } from '../customer-claims/[id]/promote/route';
import { GET as billsGet, POST as billsPost } from '../customer-bills/route';
import { GET as billGet, PATCH as billPatch } from '../customer-bills/[id]/route';
import { POST as billLines } from '../customer-bills/[id]/lines/route';
import { POST as billSubmit } from '../customer-bills/[id]/submit/route';
import { POST as billBilled } from '../customer-bills/[id]/billed/route';
import { POST as billPaid } from '../customer-bills/[id]/paid/route';
import { GET as incentivesGet, POST as incentivesPost } from '../incentives/route';
import { GET as incentiveGet, PUT as incentivePut } from '../incentives/[id]/route';
import { GET as ledgerGet } from '../incentive-ledger/route';
import { GET as ledgerSummaryGet } from '../incentive-ledger/summary/route';
import { POST as ledgerApprove } from '../incentive-ledger/[id]/approve/route';
import { POST as ledgerReject } from '../incentive-ledger/[id]/reject/route';
import { POST as ledgerPaid } from '../incentive-ledger/[id]/paid/route';
import { GET as quotationsGet, POST as quotationsPost } from '../quotations/route';
import { GET as quotationGet, PUT as quotationPut } from '../quotations/[id]/route';
import { POST as quotationDecide } from '../quotations/[id]/approve/route';
import { POST as quotationPortal } from '../quotations/portal/route';

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.gate,
  AuthError: m.AuthError,
};

const id = { id: '1' };

const cases: RouteCase[] = [
  // Vouchers
  { method: 'GET', path: '/api/vouchers', handler: vouchersGet, gate: 'role' },
  { method: 'POST', path: '/api/vouchers', handler: vouchersPost, gate: 'role', body: { type: 'RECOVERY' } },
  { method: 'GET', path: '/api/vouchers/[id]', handler: voucherPrintGet as unknown as RouteHandler, gate: 'role', params: id },
  { method: 'POST', path: '/api/vouchers/[id]/send', handler: voucherSend as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/vouchers/[id]/redeem', handler: voucherRedeem as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/vouchers/[id]/void', handler: voucherVoid as unknown as RouteHandler, gate: 'role', params: id, body: { reason: 'contract test' } },

  // Customer charges
  { method: 'GET', path: '/api/customer-charges', handler: chargesGet, gate: 'role' },
  {
    method: 'POST', path: '/api/customer-charges', handler: chargesPost, gate: 'role',
    body: { sourceType: 'JOB', jobId: 'J1', customerCode: 'C1', customerName: 'Acme', category: 'ERP', amount: 10 },
  },
  { method: 'GET', path: '/api/customer-charges/[id]', handler: chargeGet as unknown as RouteHandler, gate: 'role', params: id },
  { method: 'PATCH', path: '/api/customer-charges/[id]', handler: chargePatch as unknown as RouteHandler, gate: 'role', params: id, body: { amount: 10 } },
  { method: 'POST', path: '/api/customer-charges/[id]/send', handler: chargeSend as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/customer-charges/[id]/paid', handler: chargePaid as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/customer-charges/[id]/waive', handler: chargeWaive as unknown as RouteHandler, gate: 'role', params: id, body: { reason: 'contract test' } },
  { method: 'POST', path: '/api/customer-charges/[id]/dispute', handler: chargeDispute as unknown as RouteHandler, gate: 'role', params: id, body: { reason: 'contract test' } },

  // Customer claims (gated as the customer-charges module)
  { method: 'GET', path: '/api/customer-claims', handler: claimsGet, gate: 'role' },
  { method: 'GET', path: '/api/customer-claims/[id]', handler: claimGet as unknown as RouteHandler, gate: 'role', params: id },
  {
    method: 'POST', path: '/api/customer-claims/[id]/approve', handler: claimApprove as unknown as RouteHandler, gate: 'role', params: id,
    body: { customerCode: 'C1', customerName: 'Acme' },
  },
  { method: 'POST', path: '/api/customer-claims/[id]/reject', handler: claimReject as unknown as RouteHandler, gate: 'role', params: id, body: { reason: 'contract test' } },
  { method: 'POST', path: '/api/customer-claims/[id]/promote', handler: claimPromote as unknown as RouteHandler, gate: 'role', params: id, body: {} },

  // Customer bills
  { method: 'GET', path: '/api/customer-bills', handler: billsGet, gate: 'role' },
  { method: 'POST', path: '/api/customer-bills', handler: billsPost, gate: 'role', body: { customerCode: 'C1', customerName: 'Acme' } },
  { method: 'GET', path: '/api/customer-bills/[id]', handler: billGet as unknown as RouteHandler, gate: 'role', params: id },
  { method: 'PATCH', path: '/api/customer-bills/[id]', handler: billPatch as unknown as RouteHandler, gate: 'role', params: id, body: { claimIds: [] } },
  { method: 'POST', path: '/api/customer-bills/[id]/lines', handler: billLines as unknown as RouteHandler, gate: 'role', params: id, body: { claimIds: ['CL1'] } },
  { method: 'POST', path: '/api/customer-bills/[id]/submit', handler: billSubmit as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/customer-bills/[id]/billed', handler: billBilled as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/customer-bills/[id]/paid', handler: billPaid as unknown as RouteHandler, gate: 'role', params: id, body: {} },

  // Incentives (was login-only for POST/PUT — a money hole)
  { method: 'GET', path: '/api/incentives', handler: incentivesGet, gate: 'role' },
  { method: 'POST', path: '/api/incentives', handler: incentivesPost, gate: 'role', body: { user_id: 1, user_name: 'A', amount: 10 } },
  { method: 'GET', path: '/api/incentives/[id]', handler: incentiveGet as unknown as RouteHandler, gate: 'role', params: id },
  { method: 'PUT', path: '/api/incentives/[id]', handler: incentivePut as unknown as RouteHandler, gate: 'role', params: id, body: { amount: 10 } },

  // Incentive ledger
  { method: 'GET', path: '/api/incentive-ledger', handler: ledgerGet, gate: 'role' },
  { method: 'GET', path: '/api/incentive-ledger/summary', handler: ledgerSummaryGet, gate: 'role' },
  { method: 'POST', path: '/api/incentive-ledger/[id]/approve', handler: ledgerApprove as unknown as RouteHandler, gate: 'role', params: id, body: {} },
  { method: 'POST', path: '/api/incentive-ledger/[id]/reject', handler: ledgerReject as unknown as RouteHandler, gate: 'role', params: id, body: { reason: 'contract test' } },
  { method: 'POST', path: '/api/incentive-ledger/[id]/paid', handler: ledgerPaid as unknown as RouteHandler, gate: 'role', params: id, body: {} },

  // Quotations (POST/PUT/approve were login-only — money holes)
  { method: 'GET', path: '/api/quotations', handler: quotationsGet, gate: 'role' },
  { method: 'POST', path: '/api/quotations', handler: quotationsPost, gate: 'role', body: { customer_code: 'C1', items: [] } },
  { method: 'GET', path: '/api/quotations/[id]', handler: quotationGet as unknown as RouteHandler, gate: 'role', params: id },
  { method: 'PUT', path: '/api/quotations/[id]', handler: quotationPut as unknown as RouteHandler, gate: 'role', params: id, body: { notes: 'contract test' } },
  { method: 'POST', path: '/api/quotations/[id]/approve', handler: quotationDecide as unknown as RouteHandler, gate: 'role', params: id, body: { action: 'approve' } },
  { method: 'POST', path: '/api/quotations/portal', handler: quotationPortal, gate: 'role', body: { workshopJobId: 'WJ1' } },
];

runAuthContract('authz contract — finance', handles, cases);
