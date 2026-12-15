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
 * Regenerated 2026-12-14 for the Executive look (part 2), checked by eye:
 * both forms now print in the same look as the one-leg rental vouchers
 * (78a68fd4… → 98c6300c…, 11bad4e1… → 09e818c8…, feb8ec25… → 8ba4c011…).
 * Rental and Service Breakdown now include Agreement no. in the summary.
 */
const GOLDEN_RENTAL_LT_COMMERCIAL = 'f7a0bd793bd4e98d894442abb668dfbe091970d9fa4d307b49263591814bbd84';
const GOLDEN_RENTAL_PENDING_CLOSE = '252f07e3fc535771a455979db454b24f5a9509b3476d9d208be8e9fba0d50258';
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
  'rental-st-passenger': '3d3b1176f2750ebcd4b752f946c9104b90c633eaff6d2943e93043ac95067b2d',
  'rental-st-commercial': '94d583f97482797dd38d80381e17eddad4ca62a2be1c65c936fe44eda3e35b4d',
  'rental-lt-passenger': 'e26ebc26cfc382d24fe0cd3d807784afecc3fdff37930152e38e3e8692e0971c',
  'exchange-commercial': '24a4762d0c4c8e5990ddcfadeaad3f242898845bbf557453baed14e3efb306af',
  'service-breakdown': 'acd933cb9ec87f3e0bd492bc9ab47ad40bb3340db61e5ea0e51c5758aa4a8db9',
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
  'rental-st-open-passenger': '868c236f0299f04887af411d1885f66e3fdbe6686787d87f7fbb4ade07185342',
  'rental-st-open-commercial': '96263fcd35846c39ccde6c439ec02fe50cef1874c8c76cf473519009a6be35e7',
  'rental-st-close-passenger': 'd8c6cef55f07e295ba3648141f90c7a7ecce379bd6fc04d686881130de82ed41',
  'rental-st-close-commercial': '924d6cec57ab5c969dc7cb06159a3c2ef727031c1a87852b9374fd25817c20a2',
  'rental-lt-open-passenger': '1175f85ed9319c66a82c2bcafdcc516c7ca125bfd23b6a7679b2caa22729b8d2',
  'rental-lt-open-commercial': '2cb84b84d7a8694b66435b9a56fd8161c886a90fd670a69173462cb2b8d9b33a',
  'rental-lt-close-passenger': '0024ac681cf93c2ae6679ed9af6389707a36aeed25c37c734d85fef069e5664c',
  'rental-lt-close-commercial': 'd6af8b94f118485164dc33859f1f6312072cf5e3efeda982db986b23a8b686ee',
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
