import { describe, expect, it } from 'vitest';
import { progressSummary } from '@/lib/mobile/workflows';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { missingSignatures, voucherWorkflow } from './voucherWorkflow';

const rental: VoucherTemplate = {
  id: 'rental-st-commercial', title: 'Short-Term Rental Voucher — Commercial Vehicle', shortTitle: 'ST Rental', category: 'RENTAL', vehicleClass: 'COMMERCIAL',
  legs: 'sequential', footnotes: [], screenFootnotes: [],
  sections: [
    { key: 'open', title: 'Open Rental', fields: [{ key: 'hirer', label: 'Hirer', kind: 'text', required: true }],
      signatures: [{ key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
    { key: 'close', title: 'Close Rental', fields: [{ key: 'wiper', label: 'Wiper', kind: 'select', options: ['OK', 'Damage'] }],
      signatures: [{ key: 'close-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
  ],
};
const exchange: VoucherTemplate = { ...rental, id: 'exchange-commercial', category: 'EXCHANGE', legs: 'independent' };
const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/s.png', signedAt: '2026-10-01T00:00:00Z' });

describe('voucherWorkflow — Details → signature stage(s) → Issue', () => {
  it('follows the rental legs: one signature stage per leg', () => {
    const wf = voucherWorkflow(rental, [], {}, false);
    expect(wf.steps.map((s) => s.label)).toEqual(['Details', 'Sign Open Rental', 'Sign Close Rental', 'Issue']);
    expect(progressSummary(wf)).toBe('Step 1 of 4: Details');
  });

  it('moves to the next leg once the open leg is signed', () => {
    const wf = voucherWorkflow(rental, [sig('open-hirer')], {}, false);
    expect(progressSummary(wf)).toBe('Step 3 of 4: Sign Close Rental');
  });

  it('is complete once the PDF exists', () => {
    expect(voucherWorkflow(rental, [sig('open-hirer'), sig('close-hirer')], {}, true).complete).toBe(true);
  });

  it('one sign step per stage', () => {
    const steps = (id: string) => voucherWorkflow(getVoucherTemplate(id), [], {}, false).steps.map((s) => s.id);
    expect(steps('exchange-passenger')).toEqual(['details', 'sign-cust-in', 'sign-cust-out', 'sign-repl-out', 'sign-repl-in', 'issue']);
    expect(steps('rental-st-passenger')).toEqual(['details', 'sign-open', 'sign-close', 'issue']);
  });

  it('exchange steps are told apart by their group heading', () => {
    const labels = voucherWorkflow(getVoucherTemplate('exchange-passenger'), [], {}, false).steps.map((s) => s.label);
    expect(labels[1]).toBe('Sign Form 1 · Customer vehicle · Check-in');
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('missing requirements', () => {
  it('lists every required signature still missing, labelled by leg', () => {
    expect(missingSignatures(rental, [sig('open-hirer')])).toEqual(['Hirer signature (Close Rental)']);
    expect(missingSignatures(rental, [sig('open-hirer'), sig('close-hirer')])).toEqual([]);
  });

  it('names each missing signature with its stage', () => {
    const missing = missingSignatures(getVoucherTemplate('exchange-passenger'), [sig('cust-in-customer')]);
    expect(missing).toHaveLength(3);
    expect(new Set(missing).size).toBe(3);
    expect(missing[0]).toContain('Form 1 · Customer vehicle · Check-out');
  });

  it('asks for at least one signature when the template marks none required', () => {
    const loose: VoucherTemplate = {
      ...exchange,
      sections: exchange.sections.map((s) => ({ ...s, signatures: s.signatures.map((x) => ({ ...x, required: false })) })),
    };
    expect(missingSignatures(loose, [])).toEqual(['At least one signature']);
    expect(missingSignatures(loose, [sig('open-hirer')])).toEqual([]);
  });
});

describe('voucherWorkflow — Service Breakdown Form', () => {
  it('is Details, one sign-off, then Issue', () => {
    const wf = voucherWorkflow(getVoucherTemplate('service-breakdown'), [], {}, false);
    expect(wf.steps.map((s) => s.label)).toEqual(['Details', 'Sign Sign-off', 'Issue']);
  });

  it('asks for both signatures before Issue', () => {
    const t = getVoucherTemplate('service-breakdown');
    expect(missingSignatures(t, [sig('breakdown-staff')])).toEqual(['Acknowledged by signature (Sign-off)']);
  });
});
