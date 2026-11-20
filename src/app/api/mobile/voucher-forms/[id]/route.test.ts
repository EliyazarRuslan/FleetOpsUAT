import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getVoucherFormWithOwner: vi.fn(),
  updateVoucherFormDataGuarded: vi.fn(),
  findTemplate: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.getVoucherFormWithOwner,
  updateVoucherFormDataGuarded: m.updateVoucherFormDataGuarded,
  findTemplate: m.findTemplate,
}));

import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { GET, PATCH } from './route';
import { ConditionError } from '@/server/vehicleCondition/errors';

const DRAFT = { id: 42, voucherType: 'rental-st-passenger', status: 'DRAFT', formData: {}, signatures: [] };
const patch = (body: unknown) =>
  PATCH(
    new NextRequest('http://x/v/42', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: '42' }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', fullName: 'CCR' });
  m.getVoucherFormWithOwner.mockResolvedValue({ form: DRAFT, createdByMobileUser: 'mu-1' });
  m.updateVoucherFormDataGuarded.mockResolvedValue({ status: 'ok', form: DRAFT, droppedSections: [] });
  m.findTemplate.mockImplementation((id: string) => findVoucherTemplate(id));
});

describe('PATCH /api/mobile/voucher-forms/[id]', () => {
  it('an old queued draft without `mode` is saved as autosave (lenient)', async () => {
    const res = await patch({ formData: { 'close.mileageIn': 1500 } });
    expect(res.status).toBe(200);
    expect(m.updateVoucherFormDataGuarded).toHaveBeenCalledWith(42, { 'close.mileageIn': 1500 }, 'autosave');
  });

  it('autosave: 200 with droppedSections on the voucher record', async () => {
    m.updateVoucherFormDataGuarded.mockResolvedValueOnce({ status: 'ok', form: DRAFT, droppedSections: ['open'] });
    const res = await patch({ formData: { 'open.hirer': 'Lim' }, mode: 'autosave' });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ ...DRAFT, droppedSections: ['open'] });
  });

  it('strict mode is passed through; an unknown mode is 400', async () => {
    await patch({ formData: {}, mode: 'strict' });
    expect(m.updateVoucherFormDataGuarded).toHaveBeenCalledWith(42, {}, 'strict');
    expect((await patch({ formData: {}, mode: 'yolo' })).status).toBe(400);
  });

  it('409 SECTION_LOCKED with the locked sections', async () => {
    m.updateVoucherFormDataGuarded.mockResolvedValueOnce({ status: 'section-locked', sections: ['open'] });
    const res = await patch({ formData: { 'open.hirer': 'Lim' } });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: 'This part of the form was signed and is locked', code: 'SECTION_LOCKED', sections: ['open'],
    });
  });

  it('409 VOUCHER_LOCKED when no longer DRAFT', async () => {
    m.updateVoucherFormDataGuarded.mockResolvedValueOnce({ status: 'not-draft' });
    const res = await patch({ formData: {} });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'VOUCHER_LOCKED' });
  });

  it('503 BUSY (retryable) on lock contention', async () => {
    m.updateVoucherFormDataGuarded.mockRejectedValueOnce(new ConditionError('BUSY', 'busy'));
    const res = await patch({ formData: {} });
    expect(res.status).toBe(503);
  });

  it('404 for another CCR’s voucher, before any write', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: DRAFT, createdByMobileUser: 'mu-2' });
    const res = await patch({ formData: {} });
    expect(res.status).toBe(404);
    expect(m.updateVoucherFormDataGuarded).not.toHaveBeenCalled();
  });
});

describe('a voucher saved on an old form (removed template)', () => {
  const OLD = { ...DRAFT, voucherType: 'ccr-st-rental-commercial', formData: { 'open.hirer': 'Tan', 'open.mileageOut': 1200 } };
  beforeEach(() => m.getVoucherFormWithOwner.mockResolvedValue({ form: OLD, createdByMobileUser: 'mu-1' }));

  it('PATCH → 409 FORM_RETIRED, nothing written', async () => {
    const res = await patch({ formData: { 'open.hirer': 'Lim' } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'FORM_RETIRED', error: "This voucher was started on an old form and can't be continued. Start a new one.",
    });
    expect(m.updateVoucherFormDataGuarded).not.toHaveBeenCalled();
  });

  it('GET → 200 with the stored row', async () => {
    const res = await GET(
      new NextRequest('http://x/v/42', { headers: { authorization: 'Bearer t' } }),
      { params: Promise.resolve({ id: '42' }) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(OLD);
  });
});
