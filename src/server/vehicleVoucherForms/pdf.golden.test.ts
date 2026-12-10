import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm, VoucherFormData, VoucherTemplate, VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { renderVoucherPdf } from './pdf';
import { legForm } from './__fixtures__/rentalLeg';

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

/**
 * Every voucher type outside the Executive look (2026-12-10) keeps its PDF
 * byte for byte. Hashes taken on the commit before the Executive frame
 * (d984c0a7) with the frozen clock above.
 */
/** A small JPEG sharp can read (the 1px PNG above fails its downscale and logs). */
let photoBytes: Buffer;
beforeAll(async () => {
  const sharp = (await import('sharp')).default;
  photoBytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg().toBuffer();
});

const UNCHANGED_GOLDENS: Record<string, string> = {
  'rental-st-passenger': '376adf7bf8453723b303e42d30e0cffe44cfafc92165c7c1b6857d109e7ad406',
  'rental-st-commercial': '821b1a55a5232ff1fe6c74f60344ed0a5b3a8eee4a093cf626a4195ee084ff08',
  'rental-lt-passenger': 'c0eb1b2a52f355813de48a8afa9fd484b4cf50632e7d0dfd4877afdedf89e637',
  'exchange-commercial': 'c69782f8b0844225e084c71abe94572ff3ac322320ca15b70bae4bcf2481d73c',
  'service-breakdown': 'a2a83954d41d030a603d9c0970cf829d5342938a816b3bd8ed7e8d6b14e9c841',
  'pre-open-check': 'e89d886b39e0605772ff799817b094618702982694d115e553c4ef2b517c6df9',
};

describe('voucher PDF goldens outside the Executive look', () => {
  for (const [id, golden] of Object.entries(UNCHANGED_GOLDENS)) {
    it(`${id} is unchanged`, async () => {
      const template = id === PREOPEN_TEMPLATE.id ? PREOPEN_TEMPLATE : getVoucherTemplate(id);
      const pdf = await renderVoucherPdf(
        v2Form(id as VehicleVoucherForm['voucherType'], [], { 'details.hirer': 'Tan Ah Kow' }),
        template, async () => photoBytes, ['/uploads/a.jpg'],
      );
      expect({ [id]: sha(pdf) }).toEqual({ [id]: golden });
    });
  }
});

/**
 * Executive look (rental voucher split, 2026-12-10): one golden per one-leg
 * rental type. Checked by eye against mockup A before pinning.
 */
const EXECUTIVE_GOLDENS: Record<string, string> = {
  'rental-st-open-passenger': '993022e4ada94013981c9e7d5c0c1d130d89c32c79bbc0c2afe7c856ef78322d',
  'rental-st-open-commercial': '619be5655cee95bcd4e5a50886731579d4f81684a5a3d6f2b26497a98143ae64',
  'rental-st-close-passenger': 'f3d6ebbcfe8b9ba83cc251f7d234690c13816a3cfb5d549e3ec143966419711b',
  'rental-st-close-commercial': '71d348064a53bdf6af8d1d41ef8348376d4f2c025f6e6aeffd2ee8889e498827',
  'rental-lt-open-passenger': 'c82ad7777f503e2955c8fe6b10dc6480f35406dc1b701a3826c0f79e4dc4fb82',
  'rental-lt-open-commercial': 'd48047e05dfff02e5ed31687d987b3f98e4110b811a99b6c704e75de69416f0d',
  'rental-lt-close-passenger': '21192efe074cfdf314ed06e789d92efe40a86c3b6f67910bc47de07fa0d934ce',
  'rental-lt-close-commercial': '5e613e43027c7df6b63b81c7b163536143d7d12f7c4431661af2d6f263bc1865',
};

describe('voucher PDF goldens (Executive look)', () => {
  for (const [id, golden] of Object.entries(EXECUTIVE_GOLDENS)) {
    it(`${id} is stable`, async () => {
      const extra: VoucherFormData = id.includes('-close-') ? { 'details.openVoucherNo': 'VF-000093' } : {};
      const pdf = await renderVoucherPdf(
        legForm(id as VoucherTypeId, extra), getVoucherTemplate(id), async () => photoBytes, ['/uploads/a.jpg'],
      );
      expect({ [id]: sha(pdf) }).toEqual({ [id]: golden });
    });
  }
});
