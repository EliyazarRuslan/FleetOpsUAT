import { describe, expect, it } from 'vitest';
import { progressSummary } from '@/lib/mobile/workflows';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { blankRequiredFields, missingSignatures, voucherWorkflow } from './voucherWorkflow';

const rental: VoucherTemplate = {
  id: 'ccr-st-rental-commercial', title: 'Short Term Commercial Vehicle Open & Close Rental Voucher', shortTitle: 'ST Rental', category: 'RENTAL', vehicleClass: 'COMMERCIAL', footnotes: [],
  sections: [
    { key: 'open', title: 'Open Rental', fields: [{ key: 'hirer', label: 'Hirer', kind: 'text', required: true }],
      signatures: [{ key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
    { key: 'close', title: 'Close Rental', fields: [{ key: 'wiper', label: 'Wiper', kind: 'select', options: ['OK', 'Damage'] }],
      signatures: [{ key: 'close-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
  ],
};
const exchange: VoucherTemplate = { ...rental, id: 'ccr-swop' as VoucherTemplate['id'], category: 'EXCHANGE' };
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

  it('uses one signature stage for non-rental templates', () => {
    expect(voucherWorkflow(exchange, [], {}, false).steps.map((s) => s.label)).toEqual(['Details', 'Signatures', 'Issue']);
  });
});

describe('missing requirements', () => {
  it('lists every required signature still missing, labelled by leg', () => {
    expect(missingSignatures(rental, [sig('open-hirer')])).toEqual(['Hirer signature (Close Rental)']);
    expect(missingSignatures(rental, [sig('open-hirer'), sig('close-hirer')])).toEqual([]);
  });

  it('asks for at least one signature when the template marks none required', () => {
    const loose: VoucherTemplate = {
      ...exchange,
      sections: exchange.sections.map((s) => ({ ...s, signatures: s.signatures.map((x) => ({ ...x, required: false })) })),
    };
    expect(missingSignatures(loose, [])).toEqual(['At least one signature']);
    expect(missingSignatures(loose, [sig('open-hirer')])).toEqual([]);
  });

  it('lists blank required fields', () => {
    expect(blankRequiredFields(rental, {})).toEqual(['Hirer (Open Rental)']);
    expect(blankRequiredFields(rental, { 'open.hirer': 'Tan' })).toEqual([]);
  });
});
