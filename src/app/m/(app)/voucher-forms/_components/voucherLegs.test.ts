import { describe, it, expect } from 'vitest';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { activeSectionKey, allOkPatch, headerFacts, okAnswer, plateOf, sectionStage, templateProgress } from './voucherLegs';

const rental: VoucherTemplate = {
  id: 'ccr-st-rental-commercial', title: 'ST Rental', shortTitle: 'ST Rental', category: 'RENTAL', vehicleClass: 'COMMERCIAL', footnotes: [],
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
    expect(sectionStage(rental.sections[0], { ...rental, category: 'EXCHANGE' }, [])).toBe('plain');
  });
});

describe('headerFacts / templateProgress', () => {
  it('lists the identity facts in scan order, blank when not typed yet', () => {
    expect(headerFacts(rental, { 'open.hirer': 'Tan Ah Kow' })).toEqual([
      { label: 'Hirer', value: 'Tan Ah Kow' },
      { label: 'Agreement', value: '' },
    ]);
  });
  it('sums completion across sections', () => {
    expect(templateProgress(rental, { 'open.hirer': 'x', 'close.wiper': 'OK' })).toEqual({ filled: 2, total: 7, pct: 29 });
  });
});

describe('allOkPatch', () => {
  it('fills only blank OK-style selects, leaves filled ones alone', () => {
    expect(allOkPatch(rental.sections[0], { 'open.lamp': 'Damage' })).toEqual({ 'open.wiper': 'OK', 'open.tyre': 'Yes' });
  });
  it('is null when fewer than three fields qualify', () => {
    expect(allOkPatch(rental.sections[1], {})).toBeNull();
  });
  it('never bulk-answers a bare Yes/No question', () => {
    expect(okAnswer(['Yes', 'No'])).toBeNull();
    expect(okAnswer(['NA', 'Yes', 'Missing'])).toBe('Yes');
    expect(okAnswer(['OK', 'Damage'])).toBe('OK');
    expect(okAnswer(['Good', 'Worn'])).toBe('Good');
    expect(okAnswer(undefined)).toBeNull();
  });
});

describe('plateOf / activeSectionKey', () => {
  const form: VehicleVoucherForm = { id: 1, voucherNo: 'VF-000001', voucherType: 'ccr-st-rental-commercial', status: 'DRAFT', jobId: null, vehicleNumber: null, company: null,
    formData: {}, signatures: [], pdfUrl: null, createdByName: null, createdAt: '', updatedAt: null, signedAt: null };
  const withPlateField: VoucherTemplate = { ...rental, sections: [{ ...rental.sections[0], fields: [...rental.sections[0].fields, { key: 'reg', label: 'Reg', kind: 'text', prefill: 'vehicleNumber' }] }, rental.sections[1]] };
  it('prefers the voucher plate, else the typed vehicle-number field, else blank', () => {
    expect(plateOf({ ...form, vehicleNumber: 'GBN1A' }, withPlateField, {})).toBe('GBN1A');
    expect(plateOf(form, withPlateField, { 'open.reg': ' SNA1762G ' })).toBe('SNA1762G');
    expect(plateOf(form, withPlateField, {})).toBe('');
  });
  it('non-rental templates have no active leg', () => {
    expect(activeSectionKey({ ...rental, category: 'CHECKLIST' }, [])).toBeNull();
  });
});
