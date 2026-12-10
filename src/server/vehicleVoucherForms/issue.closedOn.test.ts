import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

const m = vi.hoisted(() => ({
  render: vi.fn(),
  finalize: vi.fn(),
  interim: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoSources: vi.fn(async () => []) }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: vi.fn(async () => []) }));
vi.mock('@/server/sharepoint/store', () => ({
  readUploadByAppUrl: vi.fn(async () => null),
  putUpload: vi.fn(async ({ relativeKey }: { relativeKey: string }) => ({ appUrl: `/uploads/${relativeKey}` })),
}));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: vi.fn(async () => ({})) }));
vi.mock('./attach', () => ({ attachVoucherPdfToJob: vi.fn(async () => undefined) }));
vi.mock('./jobLocation', () => ({ jobLocationFor: vi.fn(async () => null) }));
vi.mock('./pdf', () => ({ renderVoucherPdf: m.render }));
vi.mock('./signatureIntegrity', () => ({
  SIGNATURE_MISMATCH_CODE: 'SIGNATURE_MISMATCH',
  verifyingSignatureLoader: () => ({ loader: async () => null, mismatches: () => [] }),
}));
vi.mock('./stageSignGate', () => ({ stagesMissingReadings: vi.fn(async () => []) }));
vi.mock('./store', () => ({
  finalizeVoucher: m.finalize,
  setInterimPdf: m.interim,
  getVoucherFormWithOwner: vi.fn(),
}));

import { issueVoucher } from './issue';

const template = getVoucherTemplate('rental-st-passenger');

const LOCK = { close: '2026-12-10T10:00:00' };
const form = (formData: VehicleVoucherForm['formData'], sectionLocks: Record<string, string> = {}): VehicleVoucherForm => ({
  sectionLocks, id: 7, voucherNo: 'VF-000007', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: null,
  vehicleNumber: 'SNB4821K', company: null, formData,
  signatures: [{ slotKey: 'open-hirer', name: 'Tan', url: '/uploads/sig.png', signedAt: '2026-12-01T09:00:00' }],
  pdfUrl: null, createdByName: null, createdAt: '2026-12-01T08:00:00', updatedAt: null, signedAt: null,
});

const issue = (f: VehicleVoucherForm) =>
  issueVoucher({ form: f, template, mobileUserId: 'u1', awaitSignatures: false, signaturesText: '[]' });

beforeEach(() => {
  vi.clearAllMocks();
  m.render.mockResolvedValue(Buffer.from('%PDF-1.7\n%%EOF'));
  m.finalize.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...form({}), status: 'SIGNED', pdfUrl }));
  m.interim.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...form({}), pdfUrl }));
});

describe('issueVoucher — an old two-section voucher closed on another voucher', () => {
  it('counts the close part as done: the PDF is final and the voucher is finalised', async () => {
    const out = await issue(form({ 'close.closedOn': 'VF-000200' }, LOCK));
    expect(out).toMatchObject({ kind: 'issued', final: true });
    expect(m.finalize).toHaveBeenCalledTimes(1);
    expect(m.interim).not.toHaveBeenCalled();
    expect(m.render.mock.calls[0][5].pendingSections.size).toBe(0);
  });

  it('without closedOn the close part is still pending: interim PDF', async () => {
    const out = await issue(form({}));
    expect(out).toMatchObject({ kind: 'issued', final: false });
    expect(m.finalize).not.toHaveBeenCalled();
    expect([...m.render.mock.calls[0][5].pendingSections]).toEqual(['close']);
  });

  it('closedOn without the close lock (a client-forged key) leaves close pending: not final', async () => {
    const out = await issue(form({ 'close.closedOn': 'VF-000200' }));
    expect(out).toMatchObject({ kind: 'issued', final: false });
    expect(m.finalize).not.toHaveBeenCalled();
    expect([...m.render.mock.calls[0][5].pendingSections]).toEqual(['close']);
  });

  it('a blank closedOn does not count', async () => {
    const out = await issue(form({ 'close.closedOn': '  ' }, LOCK));
    expect(out).toMatchObject({ final: false });
  });
});
