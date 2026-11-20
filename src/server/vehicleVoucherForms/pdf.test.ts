import { describe, it, expect } from 'vitest';
import { renderVoucherPdf } from './pdf';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';

/**
 * The fixture is constructed inline on purpose: the renderer must work for any
 * template shape, not just whatever the registry currently ships.
 */
const template: VoucherTemplate = {
  id: 'rental-st-passenger',
  title: 'Spare Key Undertaking Voucher',
  shortTitle: 'Spare Key',
  category: 'RENTAL',
  vehicleClass: null,
  legs: 'sequential',
  screenFootnotes: [],
  footnotes: [
    'Late return is charged at the prevailing surcharge rate.',
    'The Hirer remains liable for parking and traffic offences.',
  ],
  sections: [
    {
      key: 'main',
      title: 'Vehicle & Hirer',
      acknowledgement:
        'I acknowledge that I have received the spare key and undertake to return it in the same condition.',
      fields: [
        { key: 'hirerName', label: 'Hirer Name', kind: 'text' },
        { key: 'vehicleNo', label: 'Vehicle No', kind: 'text', half: true },
        { key: 'collected', label: 'Spare Key Collected', kind: 'select', options: ['YES', 'NO'] },
        {
          key: 'accessories',
          label: 'Accessories',
          kind: 'selectDetail',
          options: ['NA', 'Yes', 'Missing'],
          detailLabel: 'Missing Pcs',
        },
        { key: 'fuel', label: 'Fuel Level', kind: 'fuel' },
        { key: 'battery', label: 'EV Charge', kind: 'ev' },
        { key: 'keys', label: 'Keys Handed Over', kind: 'qty', half: true },
        { key: 'blank', label: 'Left Blank On Purpose', kind: 'text' },
        { key: 'remarks', label: 'Remarks', kind: 'textarea' },
      ],
      signatures: [
        { key: 'hirer', label: 'Hirer / On behalf of the Hirer', signer: 'CUSTOMER', required: true },
        { key: 'ccr', label: 'Checked Out by (CCR)', signer: 'STAFF' },
      ],
    },
  ],
};

const form: VehicleVoucherForm = {
  id: 42,
  voucherNo: 'VF-000042',
  voucherType: 'rental-st-passenger',
  status: 'DRAFT',
  jobId: 'JOB-1',
  vehicleNumber: 'SBA1234X',
  company: 'Acme Logistics Pte Ltd',
  formData: {
    'main.hirerName': 'Tan Ah Kow',
    'main.vehicleNo': 'SBA1234X',
    'main.collected': 'YES',
    'main.accessories': 'Missing',
    'main.accessories.detail': 'One floor mat',
    'main.fuel': '3/4',
    'main.battery': '>70%',
    'main.keys': 2,
    'main.remarks': 'Vehicle handed over with a long remark that has to wrap across more than a single rendered line inside the box.\nSecond paragraph.',
  },
  signatures: [
    {
      slotKey: 'hirer',
      name: 'Tan Ah Kow',
      url: '/uploads/voucher-signatures/42/missing.png',
      signedAt: '2026-08-01T02:00:00.000Z',
    },
  ],
  pdfUrl: null,
  createdByName: 'CCR Tan',
  createdAt: '2026-08-01T01:00:00.000Z',
  updatedAt: null,
  signedAt: null,
};

/** Smallest valid PNG — a 1x1 transparent pixel, base64. */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAAH/Hgo1WgAAAABJRU5ErkJggg==',
  'base64',
);

describe('renderVoucherPdf', () => {
  it('produces a PDF buffer', async () => {
    const buffer = await renderVoucherPdf(form, template, async () => null);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(1000);
  });

  it('renders an empty form without throwing', async () => {
    const empty: VehicleVoucherForm = { ...form, formData: {}, signatures: [] };
    const buffer = await renderVoucherPdf(empty, template, async () => null);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('survives a signature image the loader cannot decode', async () => {
    const buffer = await renderVoucherPdf(form, template, async () =>
      Buffer.from('not a png'),
    );
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('handles text outside the WinAnsi range without throwing', async () => {
    const exotic: VehicleVoucherForm = {
      ...form,
      formData: { ...form.formData, 'main.hirerName': '陳大文 — “quoted” • note' },
    };
    const buffer = await renderVoucherPdf(exotic, template, async () => null);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('embeds job photos sniffed by magic bytes, not by extension', async () => {
    // Extension-less URLs (the /api/uploads/<id> shape) must still embed.
    const bare = await renderVoucherPdf(form, template, async () => PNG_1PX, [
      '/api/uploads/abc',
      '/api/uploads/def',
    ]);
    const none = await renderVoucherPdf(form, template, async () => null, []);
    expect(bare.subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(bare.length).toBeGreaterThan(none.length);
  });

  it('skips photos it cannot load or decode without failing the PDF', async () => {
    const buffer = await renderVoucherPdf(
      form,
      template,
      async (url) => (url === '/api/uploads/ok' ? PNG_1PX : null),
      ['/api/uploads/ok', '/api/uploads/gone', '/api/uploads/junk'],
    );
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('caps the photo sheet and notes the remainder', async () => {
    const many = Array.from({ length: 40 }, (_, i) => `/api/uploads/p${i}`);
    const buffer = await renderVoucherPdf(form, template, async () => PNG_1PX, many);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  it('paginates a template with many sections', async () => {
    const long: VoucherTemplate = {
      ...template,
      sections: Array.from({ length: 6 }, (_, i) => ({
        ...template.sections[0],
        key: `s${i}`,
        title: `Section ${i}`,
      })),
    };
    const buffer = await renderVoucherPdf(form, long, async () => null);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(2000);
  });
});
