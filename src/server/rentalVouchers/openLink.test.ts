import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  candidates: [] as unknown[],
  closes: [] as unknown[],
  inputs: [] as [string, unknown][],
  texts: [] as string[],
}));

vi.mock('@/lib/db', () => {
  class Request {
    input(name: string, value: unknown) { m.inputs.push([name, value]); return this; }
    async query(text: string) {
      m.texts.push(text);
      return { recordset: text.includes('SELECT TOP 20 *') ? m.candidates : m.closes };
    }
  }
  return { getReadPool: async () => ({ request: () => new Request() }) };
});

import { findOpenForClose, normalisePlate } from './openLink';

const sig = (slotKey: string) => [{ slotKey, name: 'Hirer', url: '/uploads/s.png', signedAt: '2026-12-10T00:00:00Z' }];

function row(id: number, voucher_type: string, extra: Record<string, unknown> = {}) {
  return { id, voucher_type, status: 'DRAFT', form_data: null, signatures: null, section_locks: null, ...extra };
}
const closeRow = (id: number, openNo: string) => ({ id, form_data: JSON.stringify({ 'details.openVoucherNo': openNo }) });

beforeEach(() => {
  m.candidates = [];
  m.closes = [];
  m.inputs = [];
  m.texts = [];
});

describe('normalisePlate', () => {
  it('trims, strips whitespace and upper-cases', () => {
    expect(normalisePlate(' spc 9289u ')).toBe('SPC9289U');
  });

  it('strips hyphens too — the same shape as the shared plate normaliser (I2)', () => {
    expect(normalisePlate('sba-1234a')).toBe('SBA1234A');
    expect(normalisePlate(' S B A - 1234 A ')).toBe('SBA1234A');
  });
});

describe('findOpenForClose', () => {
  it('returns none when there is no candidate', async () => {
    expect(await findOpenForClose('SPC9289U')).toEqual({ kind: 'none' });
  });

  it('binds the normalised plate', async () => {
    await findOpenForClose(' spc 9289u ');
    expect(m.inputs).toContainEqual(['plate', 'SPC9289U']);
  });

  it('binds a hyphenated plate without its hyphen (I2)', async () => {
    await findOpenForClose('SPC-9289U');
    expect(m.inputs).toContainEqual(['plate', 'SPC9289U']);
  });

  it('newest unsigned DRAFT Open is unsigned, with its VF number', async () => {
    m.candidates = [row(42, 'rental-st-open-passenger')];
    expect(await findOpenForClose('SPC9289U')).toEqual({ kind: 'unsigned', voucherId: 42, voucherNo: 'VF-000042' });
  });

  it('a signed Open leg is signed, short term, one section', async () => {
    m.candidates = [row(7, 'rental-st-open-commercial', { status: 'SIGNED' })];
    expect(await findOpenForClose('SPC9289U')).toEqual({
      kind: 'signed', voucherId: 7, voucherNo: 'VF-000007', term: 'st', twoSection: false,
    });
  });

  it('a DRAFT Open leg whose open section is signed counts as signed (long term)', async () => {
    m.candidates = [row(8, 'rental-lt-open-passenger', { signatures: JSON.stringify(sig('open-hirer')) })];
    expect(await findOpenForClose('SPC9289U')).toMatchObject({ kind: 'signed', term: 'lt', twoSection: false });
  });

  it('a two-section DRAFT with open signed and close pending is signed + twoSection', async () => {
    m.candidates = [row(9, 'rental-st-passenger', { signatures: JSON.stringify(sig('open-hirer')) })];
    expect(await findOpenForClose('SPC9289U')).toEqual({
      kind: 'signed', voucherId: 9, voucherNo: 'VF-000009', term: 'st', twoSection: true,
    });
  });

  it('a two-section voucher with open locked via section_locks is signed', async () => {
    m.candidates = [row(10, 'rental-lt-commercial', { section_locks: JSON.stringify({ open: '2026-12-10T00:00:00Z' }) })];
    expect(await findOpenForClose('SPC9289U')).toMatchObject({ kind: 'signed', twoSection: true, term: 'lt' });
  });

  it('skips a two-section voucher whose close is signed, falling to the older one', async () => {
    m.candidates = [
      row(12, 'rental-st-passenger', { signatures: JSON.stringify([...sig('open-hirer'), ...sig('close-hirer')]) }),
      row(5, 'rental-st-open-passenger'),
    ];
    expect(await findOpenForClose('SPC9289U')).toMatchObject({ voucherId: 5 });
  });

  it('skips a two-section voucher with close locked or close.closedOn set', async () => {
    m.candidates = [
      row(13, 'rental-st-passenger', { section_locks: JSON.stringify({ open: 'x', close: 'y' }) }),
      row(14, 'rental-st-passenger', { form_data: JSON.stringify({ 'close.closedOn': '2026-12-10' }) }),
    ];
    expect(await findOpenForClose('SPC9289U')).toEqual({ kind: 'none' });
  });

  it('skips an Open leg already referenced by a live Close', async () => {
    m.candidates = [row(20, 'rental-st-open-passenger', { status: 'SIGNED' }), row(15, 'rental-st-open-passenger')];
    m.closes = [closeRow(30, 'VF-000020')];
    expect(await findOpenForClose('SPC9289U')).toEqual({ kind: 'unsigned', voucherId: 15, voucherNo: 'VF-000015' });
  });

  it('passes excludeVoucherId to both queries', async () => {
    m.candidates = [row(1, 'rental-st-open-passenger')];
    await findOpenForClose('SPC9289U', { excludeVoucherId: 99 });
    expect(m.inputs.filter(([n, v]) => n === 'exclude' && v === 99)).toHaveLength(2);
  });

  it('the newest not-yet-closed candidate decides, even when an older one is signed', async () => {
    m.candidates = [row(12, 'rental-st-open-passenger'), row(5, 'rental-st-open-passenger', { status: 'SIGNED' })];
    expect(await findOpenForClose('SPC9289U')).toEqual({ kind: 'unsigned', voucherId: 12, voucherNo: 'VF-000012' });
  });

  it('pins the query predicates', async () => {
    m.candidates = [row(1, 'rental-st-open-passenger')];
    await findOpenForClose(' spc 9289u ', { excludeVoucherId: 3 });
    const [candidateSql, closeSql] = m.texts;
    for (const text of [candidateSql, closeSql]) {
      // Stored plates compare without spaces or hyphens, upper-cased (I2).
      expect(text).toContain("UPPER(REPLACE(REPLACE(vehicle_number, ' ', ''), '-', '')) = @plate");
      expect(text).toContain("status IN ('DRAFT', 'SIGNED')");
      expect(text).toContain('id <> @exclude');
      expect(text).toMatch(/voucher_type IN \(@\w+(, @\w+)*\)/);
    }
    expect(candidateSql).toContain('@ct0, @ct1');
    expect(candidateSql).toContain('@ct7');
    expect(closeSql).toContain('@cl0, @cl1, @cl2, @cl3');
    expect(m.inputs).toContainEqual(['plate', 'SPC9289U']);
    expect(m.inputs).toContainEqual(['exclude', 3]);
    expect(m.inputs).toContainEqual(['ct0', 'rental-st-open-passenger']);
    expect(m.inputs).toContainEqual(['cl0', 'rental-st-close-passenger']);
  });
});
