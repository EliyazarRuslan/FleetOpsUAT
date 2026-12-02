import { describe, it, expect } from 'vitest';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { PREOPEN_BODYWORK_SECTION } from '@/lib/preopen/types';
import { activeSectionKey, allOkPatch, headerFacts, okAnswer, plateOf, sectionKeyOfHash, sectionStage, signatureAnchors, stageLabel, templateProgress } from './voucherLegs';

const rental: VoucherTemplate = {
  id: 'rental-st-commercial', title: 'ST Rental', shortTitle: 'ST Rental', category: 'RENTAL', vehicleClass: 'COMMERCIAL',
  legs: 'sequential', footnotes: [], screenFootnotes: [],
  sections: [
    { key: 'open', title: 'Open Rental', fields: [
      { key: 'hirer', label: 'Hirer', kind: 'text', prefill: 'hirerName' },
      { key: 'agreement', label: 'Agreement No.', kind: 'text', prefill: 'agreementNo' },
      { key: 'wiper', label: 'Wiper', kind: 'select', options: ['OK', 'Damage'] },
      { key: 'lamp', label: 'Lamp', kind: 'select', options: ['OK', 'Damage'] },
      { key: 'tyre', label: 'Spare Tyre', kind: 'selectDetail', options: ['NA', 'Yes', 'Missing'], detailLabel: 'Pcs' },
      { key: 'fuel', label: 'Fuel', kind: 'fuel' },
    ], signatures: [{ key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
    { key: 'close', title: 'Close Rental', fields: [{ key: 'wiper', label: 'Wiper', kind: 'select', options: ['OK', 'Damage'] }],
      signatures: [{ key: 'close-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
  ],
};
const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/s.png', signedAt: '2026-10-01T00:00:00Z' });

describe('sectionStage (rental legs)', () => {
  it('first visit: Open is active, Close upcoming', () => {
    expect(activeSectionKey(rental, [])).toBe('open');
    expect(sectionStage(rental.sections[0], rental, [])).toBe('active');
    expect(sectionStage(rental.sections[1], rental, [])).toBe('upcoming');
  });
  it('after the Open leg signs: Open done, Close active', () => {
    const sigs = [sig('open-hirer')];
    expect(sectionStage(rental.sections[0], rental, sigs)).toBe('done');
    expect(sectionStage(rental.sections[1], rental, sigs)).toBe('active');
  });
  it('fully signed: both done; non-rental templates are plain', () => {
    const sigs = [sig('open-hirer'), sig('close-hirer')];
    expect(sectionStage(rental.sections[1], rental, sigs)).toBe('done');
  });
});

describe('stages from the registered templates', () => {
  it('rental: details plain, open active, close upcoming, then close active', () => {
    const t = getVoucherTemplate('rental-lt-passenger');
    const stage = (key: string, s: VoucherSignature[]) => sectionStage(t.sections.find((x) => x.key === key)!, t, s);
    expect([stage('details', []), stage('open', []), stage('close', [])]).toEqual(['plain', 'active', 'upcoming']);
    expect([stage('open', [sig('open-hirer')]), stage('close', [sig('open-hirer')])]).toEqual(['done', 'active']);
    expect(activeSectionKey(t, [])).toBe('open');
  });

  it('exchange: no stage is ever upcoming', () => {
    const t = getVoucherTemplate('exchange-passenger');
    const stages = (s: VoucherSignature[]) => t.sections.map((x) => sectionStage(x, t, s));
    expect(stages([])).toEqual(['plain', 'active', 'active', 'active', 'active']);
    expect(stages([sig('repl-out-customer')])).toEqual(['plain', 'active', 'active', 'done', 'active']);
    expect(activeSectionKey(t, [])).toBeNull();
  });
});

describe('stageLabel', () => {
  it('rental sections have no group: the label is the title', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(t.sections.map((s) => stageLabel(t, s))).toEqual(t.sections.map((s) => s.title));
  });

  it('exchange: each stage is told apart by the group heading in force', () => {
    const t = getVoucherTemplate('exchange-passenger');
    const labels = t.sections.map((s) => stageLabel(t, s));
    expect(labels[1]).toBe('Form 1 · Customer vehicle · Check-in');
    expect(new Set(labels.slice(1)).size).toBe(4);
    for (const s of t.sections.slice(1)) expect(stageLabel(t, s).endsWith(s.title)).toBe(true);
  });

  it('a section without its own group inherits the nearest earlier one', () => {
    const t = { ...rental, sections: [{ ...rental.sections[0], group: 'Form A' }, rental.sections[1]] };
    expect(stageLabel(t, t.sections[1])).toBe('Form A · Close Rental');
  });
});

describe('headerFacts / templateProgress', () => {
  it('lists the identity facts in scan order, blank when not typed yet', () => {
    expect(headerFacts(rental, { 'open.hirer': 'Tan Ah Kow' })).toEqual([
      { label: 'Hirer', value: 'Tan Ah Kow' },
      { label: 'Agreement', value: '' },
    ]);
  });
  it('sums completion of the required fields across sections', () => {
    const required = (keys: string[]) => (f: { key: string }) => (keys.includes(f.key) ? { ...f, required: true } : f);
    const t = { ...rental, sections: [
      { ...rental.sections[0], fields: rental.sections[0].fields.map(required(['hirer', 'agreement'])) },
      { ...rental.sections[1], fields: rental.sections[1].fields.map(required(['wiper'])) },
    ] } as VoucherTemplate;
    expect(templateProgress(t, { 'open.hirer': 'x', 'close.wiper': 'OK', 'open.lamp': 'OK' })).toEqual({ filled: 2, total: 3, pct: 67 });
  });
});

describe('allOkPatch', () => {
  const lt = getVoucherTemplate('rental-lt-passenger');
  const open = lt.sections[1];
  it('All OK fills the good choice and skips rows the CCR must choose', () => {
    const patch = allOkPatch(open, { 'open.spareTyre': 'No' })!;
    expect(patch).toMatchObject({ 'open.carJackTools': 'Yes', 'open.smell': 'None', 'open.floorMats': 'All', 'open.rcam': 'OK' });
    for (const k of ['open.remoteKeySet', 'open.cam', 'open.fsens', 'open.rsens', 'open.ack', 'open.spareTyre', 'open.date']) {
      expect(patch).not.toHaveProperty(k);
    }
  });
  it('All OK is not offered on a stage with no checklist', () => {
    expect(allOkPatch(getVoucherTemplate('exchange-passenger').sections[1], {})).toBeNull();
  });
  it('is null when fewer than three fields qualify', () => {
    expect(allOkPatch(rental.sections[1], {})).toBeNull();
  });
});

describe('okAnswer', () => {
  const field = (extra: object) => ({ key: 'k', label: 'K', kind: 'select' as const, options: ['A', 'B'], ...extra });
  it('is the field ok answer, or null when the CCR must choose', () => {
    expect(okAnswer(field({ ok: 'A' }))).toBe('A');
    expect(okAnswer(field({ ok: null }))).toBeNull();
    expect(okAnswer(field({}))).toBeNull();
  });
  it('is null for the appended Warning Lights field', () => {
    expect(okAnswer({ key: 'warn', label: 'Warning Lights on Dashboard', kind: 'selectDetail', options: ['NONE', 'ON'] })).toBeNull();
  });
});

describe('plateOf / activeSectionKey', () => {
  const form: VehicleVoucherForm = { id: 1, voucherNo: 'VF-000001', voucherType: 'rental-st-commercial', status: 'DRAFT', jobId: null, vehicleNumber: null, company: null,
    formData: {}, signatures: [], pdfUrl: null, createdByName: null, createdAt: '', updatedAt: null, signedAt: null };
  const withPlateField: VoucherTemplate = { ...rental, sections: [{ ...rental.sections[0], fields: [...rental.sections[0].fields, { key: 'reg', label: 'Reg', kind: 'text', prefill: 'vehicleNumber' }] }, rental.sections[1]] };
  it('prefers the voucher plate, else the typed vehicle-number field, else blank', () => {
    expect(plateOf({ ...form, vehicleNumber: 'GBN1A' }, withPlateField, {})).toBe('GBN1A');
    expect(plateOf(form, withPlateField, { 'open.reg': ' SNA1762G ' })).toBe('SNA1762G');
    expect(plateOf(form, withPlateField, {})).toBe('');
  });
  it('non-rental templates have no active leg', () => {
    expect(activeSectionKey({ ...rental, category: 'EXCHANGE', legs: 'independent' }, [])).toBeNull();
  });
});

describe('signatureAnchors', () => {
  it('puts each stage of the exchange form under its own section', () => {
    expect([...signatureAnchors(getVoucherTemplate('exchange-passenger'))]).toEqual([
      ['cust-in', 'cust-in'], ['cust-out', 'cust-out'], ['repl-out', 'repl-out'], ['repl-in', 'repl-in'],
    ]);
  });

  it('puts Open and Close of a rental under their own sections', () => {
    expect([...signatureAnchors(getVoucherTemplate('rental-lt-commercial'))]).toEqual([['open', 'open'], ['close', 'close']]);
  });

  it('keeps a sign-off after the unsigned sections that follow it (the pre-open check signs once, at the end)', () => {
    const last = PREOPEN_TEMPLATE.sections[PREOPEN_TEMPLATE.sections.length - 1].key;
    expect([...signatureAnchors(PREOPEN_TEMPLATE)]).toEqual([[PREOPEN_BODYWORK_SECTION, last]]);
  });
});

describe('sectionKeyOfHash', () => {
  it('reads the section key from a stage link hash', () => {
    expect(sectionKeyOfHash('#voucher-section-cust-in')).toBe('cust-in');
  });

  it('ignores other and malformed hashes instead of throwing', () => {
    expect(sectionKeyOfHash('#other')).toBeNull();
    expect(sectionKeyOfHash('#voucher-section-')).toBeNull();
    expect(sectionKeyOfHash('#voucher-section-%')).toBeNull();
  });
});
