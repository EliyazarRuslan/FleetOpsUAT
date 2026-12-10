import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const m = vi.hoisted(() => ({
  link: vi.fn(),
  rows: new Map<number, { voucher_type: string; form_data: string | null }>(),
}));

vi.mock('@/server/rentalVouchers/openLink', () => ({ findOpenForClose: m.link }));
vi.mock('@/server/vehicleVoucherForms/store', async () => ({
  findTemplate: (await import('@/lib/vehicleVouchers/registry')).findVoucherTemplate,
}));
vi.mock('@/lib/db', () => ({
  sql: { Int: 'Int' },
  getReadPool: async () => ({
    request: () => {
      const bound: Record<string, number> = {};
      const req = {
        input: (name: string, _type: unknown, value: number) => ((bound[name] = value), req),
        query: async () => ({ recordset: [m.rows.get(bound.id)].filter(Boolean) }),
      };
      return req;
    },
  }),
}));

import { NO_OPEN_VOUCHER_TEXT, prepareCloseCreation } from './closeCreation';

const openSection = findVoucherTemplate('rental-st-open-passenger')!.sections.find((s) => s.key === 'open')!;
const rowKey = openSection.fields.find((f) => f.kind === 'select')!.key;
const otherRowKey = openSection.fields.filter((f) => f.kind === 'select')[1].key;

beforeEach(() => {
  m.link.mockReset();
  m.rows.clear();
});

describe('prepareCloseCreation', () => {
  it('no Open on record: says so at details.openVoucherNo', async () => {
    m.link.mockResolvedValue({ kind: 'none' });
    const out = await prepareCloseCreation('SPC9289U', { 'details.hirer': 'Tan' });
    expect(out).toEqual({
      ok: true,
      link: { kind: 'none' },
      formData: { 'details.hirer': 'Tan', 'details.openVoucherNo': NO_OPEN_VOUCHER_TEXT },
    });
    expect(NO_OPEN_VOUCHER_TEXT).toBe('No open voucher on record');
  });

  it('unsigned Open: refuses with its VF number', async () => {
    m.link.mockResolvedValue({ kind: 'unsigned', voucherId: 5, voucherNo: 'VF-000005' });
    expect(await prepareCloseCreation('SPC9289U', {})).toEqual({ ok: false, voucherNo: 'VF-000005' });
  });

  it('signed Open: links its VF number and copies answers onto blank close rows only', async () => {
    const link = { kind: 'signed', voucherId: 7, voucherNo: 'VF-000007', term: 'st', twoSection: false };
    m.link.mockResolvedValue(link);
    m.rows.set(7, {
      voucher_type: 'rental-st-open-passenger',
      form_data: JSON.stringify({ [`open.${rowKey}`]: 'OK', [`open.${otherRowKey}`]: 'OK' }),
    });
    const out = await prepareCloseCreation('SPC9289U', { [`close.${otherRowKey}`]: 'Not OK', 'details.hirer': 'Tan' });
    expect(out).toEqual({
      ok: true,
      link,
      formData: {
        'details.hirer': 'Tan',
        [`close.${otherRowKey}`]: 'Not OK',
        [`close.${rowKey}`]: 'OK',
        'details.openVoucherNo': 'VF-000007',
      },
    });
  });

  it('signed two-section Open: copies from its own open section', async () => {
    m.link.mockResolvedValue({ kind: 'signed', voucherId: 9, voucherNo: 'VF-000009', term: 'st', twoSection: true });
    m.rows.set(9, { voucher_type: 'rental-st-passenger', form_data: JSON.stringify({ [`open.${rowKey}`]: 'OK' }) });
    const out = await prepareCloseCreation('SPC9289U', {});
    expect(out).toMatchObject({ ok: true, formData: { [`close.${rowKey}`]: 'OK', 'details.openVoucherNo': 'VF-000009' } });
  });

  it('signed Open: its hirer and make / model fill the Close’s blank details (C1), never what is there', async () => {
    m.link.mockResolvedValue({ kind: 'signed', voucherId: 7, voucherNo: 'VF-000007', term: 'st', twoSection: false });
    m.rows.set(7, {
      voucher_type: 'rental-st-open-passenger',
      form_data: JSON.stringify({ 'details.hirer': 'Acme Pte Ltd', 'details.makeModel': 'Corolla Altis', 'details.vehicleRegNo': 'SNB2222B' }),
    });
    const blank = await prepareCloseCreation('SNB2222B', { 'details.hirer': '', 'details.vehicleRegNo': 'SNB2222B' });
    expect(blank).toMatchObject({ ok: true, formData: { 'details.hirer': 'Acme Pte Ltd', 'details.makeModel': 'Corolla Altis', 'details.vehicleRegNo': 'SNB2222B' } });
    const typed = await prepareCloseCreation('SNB2222B', { 'details.hirer': 'Tan', 'details.makeModel': 'Typed model' });
    expect(typed).toMatchObject({ ok: true, formData: { 'details.hirer': 'Tan', 'details.makeModel': 'Typed model' } });
  });
});
