import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  return {
    AuthError,
    requireModuleAction: vi.fn(),
    logActionAudit: vi.fn(),
    accountQuery: vi.fn(),
    findAccountMxCustomer: vi.fn(),
    saveAccountMxCustomer: vi.fn(),
  };
});

const pool = { request: () => ({ input() { return this; }, query: m.accountQuery }) };

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/lib/db', () => ({ getPool: async () => pool, sql: { UniqueIdentifier: 'uuid' } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/limousineOptions', () => ({
  LIMOUSINE_WRITE_ROLES: ['super_admin', 'cce'],
  isMissingTable: (error: unknown) => (error as { number?: number })?.number === 208,
}));
vi.mock('@/server/limoInvoice/schema', () => ({ MISSING_LIMO_INVOICE_SCHEMA: 'not set up' }));
vi.mock('@/server/limoInvoice/store', () => ({ findAccountMxCustomer: m.findAccountMxCustomer, saveAccountMxCustomer: m.saveAccountMxCustomer }));

import { PUT } from './route';

const ACCOUNT_ID = '0b9d3c1e-9d0a-4a52-8a0b-6f2f3d4c5e61';
const USER = { userId: 7, email: 'cce@example.test', role: 'cce' };

const ctx = (accountId = ACCOUNT_ID) => ({ params: Promise.resolve({ accountId }) });
const put = (body: unknown) => new NextRequest(`http://localhost/api/limousine/accounts/${ACCOUNT_ID}/mx-customer`, {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.logActionAudit.mockResolvedValue(undefined);
  m.accountQuery.mockResolvedValue({ recordset: [{ company_name: 'Example Mobility', account_code: 'EXM' }] });
  m.findAccountMxCustomer.mockResolvedValue(null);
  m.saveAccountMxCustomer.mockResolvedValue(undefined);
});

describe('PUT /api/limousine/accounts/[accountId]/mx-customer', () => {
  it('asks Access Control for the limousine · mx-customer action', async () => {
    await PUT(put({ mxCustomer: 'C00000430' }), ctx());
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'limousine', 'mx-customer', { legacyRoles: ['super_admin', 'cce'] });
  });

  it('refuses a caller without the action and saves nothing', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await PUT(put({ mxCustomer: 'C00000430' }), ctx());
    expect(res.status).toBe(403);
    expect(m.saveAccountMxCustomer).not.toHaveBeenCalled();
  });

  it('answers 404 for an account id that is not a uuid, before touching the database', async () => {
    const res = await PUT(put({ mxCustomer: 'C00000430' }), ctx("x' OR 1=1--"));
    expect(res.status).toBe(404);
    expect(m.accountQuery).not.toHaveBeenCalled();
  });

  it.each([
    ['characters Maximo does not use', { mxCustomer: "C0000'; DROP--" }],
    ['a number that is too short', { mxCustomer: 'C1' }],
    ['a number that is too long', { mxCustomer: 'C'.repeat(31) }],
    ['a value that is not text', { mxCustomer: 430 }],
    ['a body that is not JSON', '{nope'],
  ])('rejects %s', async (_name, body) => {
    const res = await PUT(put(body), ctx());
    expect(res.status).toBe(400);
    expect(m.saveAccountMxCustomer).not.toHaveBeenCalled();
  });

  it('answers 404 when the account does not exist', async () => {
    m.accountQuery.mockResolvedValue({ recordset: [] });
    const res = await PUT(put({ mxCustomer: 'C00000430' }), ctx());
    expect(res.status).toBe(404);
    expect(m.saveAccountMxCustomer).not.toHaveBeenCalled();
  });

  it('saves the number trimmed and upper-cased, as the acting user, and audits old → new', async () => {
    m.findAccountMxCustomer.mockResolvedValue('C00000111');
    const res = await PUT(put({ mxCustomer: '  c00000430 ' }), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { mxCustomer: 'C00000430' } });
    expect(m.saveAccountMxCustomer).toHaveBeenCalledWith(pool, ACCOUNT_ID, 'C00000430', 7);
    expect(m.logActionAudit).toHaveBeenCalledWith(USER, expect.objectContaining({
      action: 'UPDATE', module: 'limousine', recordId: ACCOUNT_ID, fieldName: 'mx_customer', oldValue: 'C00000111', newValue: 'C00000430',
      summary: 'Set Maximo customer number to C00000430 on limousine account EXM',
    }));
  });

  it('clears the number on an empty value', async () => {
    m.findAccountMxCustomer.mockResolvedValue('C00000430');
    const res = await PUT(put({ mxCustomer: '' }), ctx());
    expect(await res.json()).toEqual({ success: true, data: { mxCustomer: null } });
    expect(m.saveAccountMxCustomer).toHaveBeenCalledWith(pool, ACCOUNT_ID, null, 7);
    expect(m.logActionAudit.mock.calls[0][1].summary).toBe('Cleared the Maximo customer number on limousine account EXM');
  });

  it('writes and audits nothing when the number is unchanged', async () => {
    m.findAccountMxCustomer.mockResolvedValue('C00000430');
    const res = await PUT(put({ mxCustomer: 'c00000430' }), ctx());
    expect(res.status).toBe(200);
    expect(m.saveAccountMxCustomer).not.toHaveBeenCalled();
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('answers 503 with the setup hint before the table exists', async () => {
    m.findAccountMxCustomer.mockRejectedValue(Object.assign(new Error('Invalid object name'), { number: 208 }));
    const res = await PUT(put({ mxCustomer: 'C00000430' }), ctx());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, error: 'not set up' });
  });

  it('hides an unexpected error from the caller', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.saveAccountMxCustomer.mockRejectedValue(new Error('deadlock victim, server GBWH03V'));
    const res = await PUT(put({ mxCustomer: 'C00000430' }), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to save the Maximo customer number' });
    spy.mockRestore();
  });
});
