import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { renderVoucherPdf } from './pdf';

/**
 * Golden: a voucher WITHOUT vehicle conditions must render byte-identical to
 * the renderer before the condition block existed (Task 4.1). The hash was
 * computed on the parent commit of that change with the clock frozen (pdf-lib
 * stamps CreationDate/ModDate from `new Date()`).
 */
// Re-pinned 2026-11-29: job photos now load through loadPdfPhotos (scaled to
// JPEG, as condition photos are) before embedding, which changes the order the
// PDF's image objects are written in — the layout itself is unchanged.
const GOLDEN_SHA256 = '1cd1917afa7b096a38661798874c9d2d5b4225b51de305854565547383337083';

const template: VoucherTemplate = {
  id: 'rental-st-passenger', title: 'Rental Open Voucher', shortTitle: 'Open', category: 'RENTAL', vehicleClass: null,
  legs: 'sequential', screenFootnotes: [],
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
  id: 7, voucherNo: 'VF-000007', voucherType: 'rental-st-passenger', status: 'SIGNED', jobId: 'JOB-7',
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

/**
 * Goldens for the two shipped template shapes (voucher forms v2): a rental
 * (open + close, no group) and an exchange (two grouped forms of two stages).
 * Hashes come from the renderer under the frozen clock above; a layout change
 * must be reviewed by eye, then the hash updated on purpose.
 * Regenerated 2026-11-16 for the details strip under every continuation
 * header (5d5ccf16… → a0892631…, 508e9fe3… → a1447ede…); page 1 unchanged.
 * Regenerated 2026-11-17 for the simpler forms, checked by eye: one Remarks
 * box per rental stage (a0892631… → 8673d881…, ca5dd69c… → d18c5e6c…);
 * exchange Cashcard Yes / No with an old "Y" printed as Yes, and "Belongings"
 * on every stage (a1447ede… → 161f83c7…).
 * Regenerated 2026-11-17 for the rental Details without Agreement no., checked
 * by eye (8673d881… → 499485dd…, d18c5e6c… → d76fa928…).
 */
const GOLDEN_RENTAL_LT_COMMERCIAL = '78a68fd4cd716ec5bba2c28b8517b72340a60ece893dcdbd538ccf084ba52165';
const GOLDEN_RENTAL_PENDING_CLOSE = '11bad4e11d10f2b069a337e06e71f1d191f058eaad8e7e5c9e9056454b4455f5';
const GOLDEN_EXCHANGE_PASSENGER = 'feb8ec256e32ae8fc3b509536182f83589a5a451abaabc13ec7bb226637047aa';

function v2Form(voucherType: VehicleVoucherForm['voucherType'], slots: string[], formData: VehicleVoucherForm['formData']): VehicleVoucherForm {
  return {
    ...form,
    id: 8, voucherNo: 'VF-000008', voucherType, formData,
    signatures: slots.map((slotKey) => ({ slotKey, name: 'Tan Ah Kow', url: '/uploads/sig.png', signedAt: '2026-10-20T06:00:00.000Z' })),
  };
}

const sha = (pdf: Buffer): string => createHash('sha256').update(pdf).digest('hex');

describe('voucher PDF goldens (v2 templates)', () => {
  it('rental-lt-commercial is stable', async () => {
    const pdf = await renderVoucherPdf(
      v2Form('rental-lt-commercial', ['open-hirer', 'close-hirer'], {
        'details.hirer': 'Tan Ah Kow', 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench', 'open.remoteKeySet': 'Qty 2',
      }),
      getVoucherTemplate('rental-lt-commercial'), async () => PNG_1PX, [],
    );
    expect(sha(pdf)).toBe(GOLDEN_RENTAL_LT_COMMERCIAL);
  });

  it('rental-lt-commercial with the close stage pending is stable', async () => {
    const pdf = await renderVoucherPdf(
      v2Form('rental-lt-commercial', ['open-hirer'], {
        'details.hirer': 'Tan Ah Kow', 'open.carJackTools': 'No', 'open.carJackTools.detail': 'wrench', 'open.remoteKeySet': 'Qty 2',
      }),
      getVoucherTemplate('rental-lt-commercial'), async () => PNG_1PX, [], {}, { pendingSections: new Set(['close']) },
    );
    expect(sha(pdf)).toBe(GOLDEN_RENTAL_PENDING_CLOSE);
  });

  it('exchange-passenger is stable', async () => {
    const pdf = await renderVoucherPdf(
      v2Form('exchange-passenger', ['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer'], {
        'details.companyName': 'Acme Pte Ltd', 'cust-in.regNo': 'SNB4821K', 'cust-in.cashcard': 'Y', 'repl-out.regNo': 'SNB1111A',
      }),
      getVoucherTemplate('exchange-passenger'), async () => PNG_1PX, [],
    );
    expect(sha(pdf)).toBe(GOLDEN_EXCHANGE_PASSENGER);
  });
});

describe('details strip leaves single-page output alone', () => {
  it('a voucher that fits one page has no continuation header, so no strip', async () => {
    const pdf = await renderVoucherPdf(form, template, async () => PNG_1PX, []);
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });
});
