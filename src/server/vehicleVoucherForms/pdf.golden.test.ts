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
  id: 'rental-st-passenger', title: 'Rental Open Voucher', shortTitle: 'Open', category: 'CHECKLIST', vehicleClass: null,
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
 * Regenerated 2026-12-14 for the Executive look (part 2), checked by eye:
 * both forms now print in the same look as the one-leg rental vouchers
 * (78a68fd4… → 98c6300c…, 11bad4e1… → 09e818c8…, feb8ec25… → 8ba4c011…).
 */
const GOLDEN_RENTAL_LT_COMMERCIAL = '98c6300c17530a1b20740765cb1c2c0f183a00ec73109fffd4611479a4d1a441';
const GOLDEN_RENTAL_PENDING_CLOSE = '09e818c8b115a1af9e2a805957d6d258414ef8be94019982af492be793cd736d';
const GOLDEN_EXCHANGE_PASSENGER = '8ba4c01177df63d909a217feb64e6714ea3bccb6cdb7da8f8bbe7400e6219164';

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
 * The one form outside the Executive look (Pre-Open) keeps its PDF byte for
 * byte. Hash taken on the commit before the Executive frame (d984c0a7) with
 * the frozen clock above.
 */
/** A small JPEG sharp can read (the 1px PNG above fails its downscale and logs). */
let photoBytes: Buffer;
beforeAll(async () => {
  const sharp = (await import('sharp')).default;
  photoBytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg().toBuffer();
});

const UNCHANGED_GOLDENS: Record<string, string> = {
  'pre-open-check': 'e89d886b39e0605772ff799817b094618702982694d115e553c4ef2b517c6df9',
};

/** The same sparse form every per-type golden below renders: one detail, no signatures, one job photo. */
const sparsePdf = (id: string, template: VoucherTemplate): Promise<Buffer> =>
  renderVoucherPdf(
    v2Form(id as VehicleVoucherForm['voucherType'], [], { 'details.hirer': 'Tan Ah Kow' }),
    template, async () => photoBytes, ['/uploads/a.jpg'],
  );

describe('voucher PDF goldens outside the Executive look', () => {
  for (const [id, golden] of Object.entries(UNCHANGED_GOLDENS)) {
    it(`${id} is unchanged`, async () => {
      expect({ [id]: sha(await sparsePdf(id, PREOPEN_TEMPLATE)) }).toEqual({ [id]: golden });
    });
  }
});

/**
 * Executive look, part 2 (2026-12-14): the two-section rental vouchers,
 * Vehicle Exchange and Service Breakdown. Until then these five were pinned to
 * the house style (376adf7b…, 821b1a55…, c0eb1b2a…, c69782f8…, a2a83954…).
 * Checked by eye before pinning.
 */
const EXECUTIVE_PART2_GOLDENS: Record<string, string> = {
  'rental-st-passenger': 'b8d3a38fbc3c636616b811343bc3ff311664df0f27dbe0a804f27a2eeb41a815',
  'rental-st-commercial': '9f67d423dbc312a90003740536870ea1fb40d46953be720dbbc71a8895d15f4a',
  'rental-lt-passenger': '04253c8e40752b064fed005cb25c010dff38fb1adcd97694b1ad5a5103d2cd87',
  'exchange-commercial': '24a4762d0c4c8e5990ddcfadeaad3f242898845bbf557453baed14e3efb306af',
  'service-breakdown': '1d127fdfd80fefe5d931878338546efa741e5660e8ee56c6312fa799b3ca3061',
};

describe('voucher PDF goldens (Executive look, part 2)', () => {
  for (const [id, golden] of Object.entries(EXECUTIVE_PART2_GOLDENS)) {
    it(`${id} is stable`, async () => {
      expect({ [id]: sha(await sparsePdf(id, getVoucherTemplate(id))) }).toEqual({ [id]: golden });
    });
  }
});

/**
 * Executive look (rental voucher split, 2026-12-10): one golden per one-leg
 * rental type. Checked by eye against mockup A before pinning.
 */
const EXECUTIVE_GOLDENS: Record<string, string> = {
  'rental-st-open-passenger': '818d470d82ecdf2300d3b2825aeb9fecef8b392ab4793332803061d81d075482',
  'rental-st-open-commercial': '7ec2a7fa33147e83c69c1a8195f9edb4a605f199050088efb8c6a06c08e71b27',
  'rental-st-close-passenger': 'f86add6be5c2c05d1a31fa48c925aea0b05549e0fa7d4b7c6dd2ab59b0488683',
  'rental-st-close-commercial': '1dac27150b01e22866e16a25460d171ffda9875328593d8ac658b4062f47dd8f',
  'rental-lt-open-passenger': '322b2f3129c47737f896e150b3e5e3f1cd40e5c09e3158cea509ba4450b47fef',
  'rental-lt-open-commercial': 'a690a28689e7de634f4d67be6491e6fdbf588ace3c48f50a895c74d450cd5923',
  'rental-lt-close-passenger': '5cfa6eda2a8b00031d745329cced4dc6ac11f29bf4061fd92d68b781f4ca226f',
  'rental-lt-close-commercial': '159bfcb532a96ce85d328f15c532e459837a2e49612d14a8e7e185fd1b3e1c8f',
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
