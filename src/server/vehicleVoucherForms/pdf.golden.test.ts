import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { renderVoucherPdf } from './pdf';

/**
 * Golden: a voucher WITHOUT vehicle conditions must render byte-identical to
 * the renderer before the condition block existed (Task 4.1). The hash was
 * computed on the parent commit of that change with the clock frozen (pdf-lib
 * stamps CreationDate/ModDate from `new Date()`).
 */
const GOLDEN_SHA256 = 'e39cef65ae8bb639a4b69f1ab354dbe22baa79421132addac73098b77a5fe953';

const template: VoucherTemplate = {
  id: 'spare-key-undertaking', title: 'Rental Open Voucher', shortTitle: 'Open', category: 'RENTAL', vehicleClass: null,
  footnotes: ['The Hirer remains liable for parking and traffic offences.'],
  sections: [
    {
      key: 'checkOut', title: 'Check-out',
      acknowledgement: 'I acknowledge receipt of the vehicle in the condition recorded.',
      fields: [
        { key: 'hirer', label: 'Hirer Name', kind: 'text' },
        { key: 'mileage', label: 'Mileage', kind: 'qty', half: true },
        { key: 'fuel', label: 'Fuel Level', kind: 'fuel' },
        { key: 'remarks', label: 'Remarks', kind: 'textarea' },
      ],
      signatures: [{ key: 'hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }],
    },
    {
      key: 'checkIn', title: 'Check-in',
      fields: [{ key: 'mileage', label: 'Mileage', kind: 'qty', half: true }],
      signatures: [{ key: 'ccr', label: 'Checked in by (CCR)', signer: 'STAFF' }],
    },
  ],
};

const form: VehicleVoucherForm = {
  id: 7, voucherNo: 'VF-000007', voucherType: 'spare-key-undertaking', status: 'SIGNED', jobId: 'JOB-7',
  vehicleNumber: 'SNB4821K', company: 'Acme Pte Ltd',
  formData: { 'checkOut.hirer': 'Tan Ah Kow', 'checkOut.mileage': 12345, 'checkOut.fuel': '3/4', 'checkOut.remarks': 'Clean.' },
  signatures: [{ slotKey: 'hirer', name: 'Tan Ah Kow', url: '/uploads/sig.png', signedAt: '2026-10-20T06:00:00.000Z' }],
  pdfUrl: null, createdByName: 'CCR Tan', createdAt: '2026-10-20T05:00:00.000Z', updatedAt: null, signedAt: null,
};

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-21T00:00:00.000Z'));
});
afterAll(() => {
  vi.useRealTimers();
});

describe('voucher PDF golden (no conditions)', () => {
  it('is byte-identical to the pre-condition renderer', async () => {
    const pdf = await renderVoucherPdf(form, template, async () => PNG_1PX, ['/uploads/a.png', '/uploads/b.png']);
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(GOLDEN_SHA256);
  });
});
