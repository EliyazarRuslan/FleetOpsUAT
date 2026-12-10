import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

const m = vi.hoisted(() => ({
  get: vi.fn(),
  issue: vi.fn(),
  audit: vi.fn(),
  query: vi.fn(),
  inputs: {} as Record<string, unknown>,
}));

vi.mock('@/lib/db', () => ({
  sql: { Int: 'Int', MAX: -1, NVarChar: (n: number) => `NVarChar(${n})` },
  getPool: async () => ({
    request: () => {
      const req = {
        input: (name: string, _t: unknown, value: unknown) => ((m.inputs[name] = value), req),
        query: m.query,
      };
      return req;
    },
  }),
}));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));
vi.mock('@/server/vehicleVoucherForms/issue', () => ({ issueVoucher: m.issue }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.get,
  findTemplate: (id: string) => getVoucherTemplate(id as never),
}));

import { closeTwoSectionVoucher } from './closeTwoSection';

const by = { id: 'mu-1', name: 'Tan' };
const sig = (slotKey: string) => ({ slotKey, name: 'Tan', url: '/uploads/s.png', signedAt: '2026-12-01T09:00:00' });
const row = (over: Partial<VehicleVoucherForm> = {}) => ({
  form: {
    id: 7, voucherNo: 'VF-000007', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: null,
    vehicleNumber: 'SNB4821K', company: null, formData: {}, signatures: [sig('open-hirer')],
    pdfUrl: null, createdByName: null, createdAt: null, updatedAt: null, signedAt: null, ...over,
  } as VehicleVoucherForm,
  createdByMobileUser: 'owner-1',
  signaturesText: '[{"slotKey":"open-hirer"}]',
});

beforeEach(() => {
  vi.clearAllMocks();
  m.audit.mockResolvedValue(undefined);
  m.query.mockResolvedValue({ rowsAffected: [1] });
  m.issue.mockResolvedValue({ kind: 'issued', pdfUrl: '/uploads/x.pdf', final: true });
  m.get.mockResolvedValue(row());
});

describe('closeTwoSectionVoucher', () => {
  it('marks closedOn + close lock with a guarded, parameterised update, audits, then issues the final PDF', async () => {
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    const sqlText = String(m.query.mock.calls[0][0]);
    expect(sqlText).toContain("status = 'DRAFT'");
    expect(sqlText).toContain('$."close.closedOn"');
    expect(sqlText).toContain('$.close');
    expect(sqlText).not.toContain('VF-000200');
    expect(m.inputs).toMatchObject({ id: 7, closed_on: 'VF-000200' });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VOUCHER_CLOSED_ELSEWHERE', recordId: '7' }));
    expect(m.issue).toHaveBeenCalledWith(expect.objectContaining({ mobileUserId: 'owner-1', awaitSignatures: false }));
  });

  it('skips a voucher whose close is already signed (no write, no issue)', async () => {
    m.get.mockResolvedValue(row({ signatures: [sig('open-hirer'), sig('close-hirer')] }));
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    expect(m.query).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });

  it('skips a voucher that is no longer a draft', async () => {
    m.get.mockResolvedValue(row({ status: 'SIGNED' }));
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('does nothing more when the guarded update matched no row', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.query.mockResolvedValue({ rowsAffected: [0] });
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    expect(m.audit).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('a skipped finalise (guarded update matched no row) is logged with the voucher and the Close number (I3)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.query.mockResolvedValue({ rowsAffected: [0] });
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    expect(error).toHaveBeenCalledTimes(1);
    const logged = error.mock.calls[0].map(String).join(' ');
    expect(logged).toContain('7');
    expect(logged).toContain('VF-000200');
    error.mockRestore();
  });

  it('logs an issue the final PDF was refused for', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.issue.mockResolvedValue({ kind: 'refused', status: 409, error: 'x', code: 'STAGE_INCOMPLETE' });
    await closeTwoSectionVoucher(7, 'VF-000200', by);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
