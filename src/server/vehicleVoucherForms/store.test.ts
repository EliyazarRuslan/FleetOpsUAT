import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  findVoucherTemplate: vi.fn(),
  query: vi.fn(),
  input: vi.fn(),
  schema: vi.fn(async () => false),
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    Int: 'Int',
    NVarChar: Object.assign((n?: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
  },
}));
// Breakdown form saves lock the voucher even before the condition migration.
vi.mock('@/server/vehicleCondition/txn', () => ({
  inConditionTransaction: (work: () => Promise<unknown>) => work(),
  txExec: () => () => ({ input: m.input.mockReturnThis(), query: m.query }),
}));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.schema }));
vi.mock('@/lib/vehicleVouchers/registry', () => ({
  findVoucherTemplate: m.findVoucherTemplate,
  VOUCHER_TEMPLATES: [],
}));

import {
  addSignature,
  createVoucherForm,
  finalizeVoucher,
  getVoucherForm,
  listVoucherForms,
  parseFormData,
  parseSignatures,
  setInterimPdf,
  updateVoucherFormDataGuarded,
} from './store';

const TEMPLATE = {
  id: 'rental-st-passenger',
  title: 'Short-Term Rental Voucher — Passenger Vehicle',
  shortTitle: 'ST Rental · Passenger',
  category: 'RENTAL',
  vehicleClass: null,
  footnotes: [],
  sections: [
    {
      key: 'main',
      title: 'Undertaking',
      fields: [],
      signatures: [{ key: 'hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }],
    },
  ],
};

const ROW = {
  id: 42,
  voucher_type: 'rental-st-passenger',
  status: 'DRAFT',
  job_id: 'JOB-1',
  vehicle_number: 'SBA1234X',
  company: 'Acme Pte Ltd',
  form_data: '{"main.name":"Tan","main.keys":2,"main.ok":true,"main.bad":{"x":1}}',
  signatures: '[{"slotKey":"hirer","name":"Tan","url":"/uploads/sig/a.png","signedAt":"2026-08-01T02:00:00.000Z"}]',
  pdf_url: null,
  created_by_mobile_user: 'mu-1',
  created_by_name: 'CCR Tan',
  created_at: new Date('2026-08-01T01:00:00.000Z'),
  updated_at: null,
  signed_at: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.findVoucherTemplate.mockReturnValue(TEMPLATE);
  m.schema.mockResolvedValue(false);
  m.query.mockResolvedValue({ recordset: [ROW] });
  m.getPool.mockResolvedValue({
    request: () => ({ input: m.input.mockReturnThis(), query: m.query }),
  });
});

describe('JSON column parsing', () => {
  it('keeps primitives and drops non-primitive values', () => {
    expect(parseFormData(ROW.form_data)).toEqual({
      'main.name': 'Tan',
      'main.keys': 2,
      'main.ok': true,
    });
  });

  it('falls back to empty on bad or non-object JSON', () => {
    expect(parseFormData('not json{')).toEqual({});
    expect(parseFormData('[1,2]')).toEqual({});
    expect(parseFormData(null)).toEqual({});
    expect(parseSignatures('not json{')).toEqual([]);
    expect(parseSignatures('{"a":1}')).toEqual([]);
  });

  it('drops signature entries missing slotKey or url', () => {
    expect(parseSignatures('[{"name":"x"},{"slotKey":"a","url":"/uploads/a.png"}]')).toEqual([
      { slotKey: 'a', name: '', url: '/uploads/a.png', signedAt: '' },
    ]);
  });
});

describe('row mapping', () => {
  it('maps a row onto VehicleVoucherForm', async () => {
    const form = await getVoucherForm(42);
    expect(form).toMatchObject({
      id: 42,
      voucherNo: 'VF-000042',
      voucherType: 'rental-st-passenger',
      status: 'DRAFT',
      jobId: 'JOB-1',
      vehicleNumber: 'SBA1234X',
      company: 'Acme Pte Ltd',
      pdfUrl: null,
      createdByName: 'CCR Tan',
      createdAt: '2026-08-01T01:00:00.000Z',
      updatedAt: null,
      signedAt: null,
    });
    expect(form?.signatures).toHaveLength(1);
  });

  it('normalises an unexpected status to DRAFT', async () => {
    m.query.mockResolvedValueOnce({ recordset: [{ ...ROW, status: 'WEIRD' }] });
    expect((await getVoucherForm(42))?.status).toBe('DRAFT');
  });

  it('returns null when the row is missing', async () => {
    m.query.mockResolvedValueOnce({ recordset: [] });
    expect(await getVoucherForm(99)).toBeNull();
  });
});

describe('createVoucherForm', () => {
  it('rejects a voucher type the registry does not know', async () => {
    m.findVoucherTemplate.mockReturnValue(null);
    await expect(
      createVoucherForm({
        voucherType: 'nope',
        formData: {},
        createdBy: { id: 'mu-1', name: 'CCR Tan' },
      }),
    ).rejects.toThrow(/Unknown voucher type/);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('inserts and maps the OUTPUT row', async () => {
    const form = await createVoucherForm({
      voucherType: 'rental-st-passenger',
      jobId: 'JOB-1',
      formData: { 'main.name': 'Tan' },
      createdBy: { id: 'mu-1', name: 'CCR Tan' },
    });
    expect(form.voucherNo).toBe('VF-000042');
    expect(m.query.mock.calls[0][0]).toContain('INSERT INTO fc_vehicle_voucher_forms');
    // Trigger-safe: id INTO a table variable, then the row re-selected in the same batch.
    expect(m.query.mock.calls[0][0]).toMatch(/OUTPUT INSERTED\.id INTO @out[\s\S]*SELECT v\.\*, [^;]*job_replacement_decision FROM fc_vehicle_voucher_forms v INNER JOIN @out/);
  });
});

describe('createVoucherForm — server-only keys', () => {
  it('drops a client-supplied close.closedOn before the insert', async () => {
    await createVoucherForm({
      voucherType: 'rental-st-passenger',
      formData: { 'main.name': 'Tan', 'close.closedOn': 'VF-000200' },
      createdBy: { id: 'mu-1', name: 'CCR Tan' },
    });
    const stored = m.input.mock.calls.find((c) => c[0] === 'form_data')?.[2] as string;
    expect(JSON.parse(stored)).toEqual({ 'main.name': 'Tan' });
  });
});

describe('status-guarded mutations', () => {
  it('pre-migration form save: not-draft when nothing matched the DRAFT guard', async () => {
    m.query.mockResolvedValueOnce({ recordset: [ROW] }).mockResolvedValueOnce({ recordset: [] });
    expect(await updateVoucherFormDataGuarded(42, { a: 'b' })).toEqual({ status: 'not-draft' });
    expect(m.query.mock.calls[1][0]).toContain("status = 'DRAFT'");
  });

  it('finalizeVoucher rejects a URL outside /uploads/', async () => {
    await expect(finalizeVoucher(42, 'https://evil.example/x.pdf')).rejects.toThrow(/uploads/);
  });

  it('finalizeVoucher guards on DRAFT', async () => {
    await finalizeVoucher(42, '/uploads/voucher-forms/42/a.pdf');
    expect(m.query.mock.calls[0][0]).toContain("status = 'DRAFT'");
    expect(m.query.mock.calls[0][0]).toContain('OUTPUT INSERTED.id INTO @out');
  });
});

describe('setInterimPdf', () => {
  it('rejects a URL outside /uploads/', async () => {
    await expect(setInterimPdf(42, 'javascript:alert(1)', '[]')).rejects.toThrow(/uploads/);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('guards on the exact stored signatures text the PDF was issued for (parameterised)', async () => {
    const inputs: Record<string, unknown> = {};
    m.getPool.mockResolvedValue({
      request: () => {
        const r = { input: (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return r; }, query: m.query };
        return r;
      },
    });
    await setInterimPdf(42, '/uploads/voucher-forms/42/a.pdf', ROW.signatures);
    const text = m.query.mock.calls[0][0] as string;
    expect(text).toContain('signatures = @signatures');
    expect(inputs).toMatchObject({ id: 42, pdf_url: '/uploads/voucher-forms/42/a.pdf', signatures: ROW.signatures });
  });

  it('a row whose signatures column is NULL matches only a NULL snapshot', async () => {
    await setInterimPdf(42, '/uploads/voucher-forms/42/a.pdf', null);
    expect(m.query.mock.calls[0][0]).toMatch(/signatures IS NULL AND @signatures IS NULL/);
  });

  it('exposes the raw signatures text with the read (the snapshot a guarded write compares)', async () => {
    const { getVoucherFormWithOwner } = await import('./store');
    expect((await getVoucherFormWithOwner(42))?.signaturesText).toBe(ROW.signatures);
  });

  it('sets pdf_url on a DRAFT only, leaves status and signed_at alone, returns the row', async () => {
    const form = await setInterimPdf(42, '/uploads/voucher-forms/42/a.pdf', ROW.signatures);
    const text = m.query.mock.calls[0][0] as string;
    expect(text).toMatch(/SET pdf_url = @pdf_url, updated_at = GETDATE\(\)/);
    expect(text).toContain("WHERE id = @id AND status = 'DRAFT'");
    expect(text).not.toMatch(/status\s*=\s*'SIGNED'|signed_at/);
    expect(text).toContain('OUTPUT INSERTED.id INTO @out');
    expect(form?.status).toBe('DRAFT');
  });

  it('null when the voucher is no longer a draft', async () => {
    m.query.mockResolvedValueOnce({ recordset: [] });
    expect(await setInterimPdf(42, '/uploads/voucher-forms/42/a.pdf', ROW.signatures)).toBeNull();
  });
});

describe('addSignature', () => {
  it('rejects a URL outside /uploads/', async () => {
    await expect(
      addSignature(42, { slotKey: 'hirer', name: 'Tan', url: 'javascript:alert(1)' }),
    ).rejects.toThrow(/uploads/);
  });

  it('rejects a slot key the template does not define', async () => {
    await expect(
      addSignature(42, { slotKey: 'ghost', name: 'Tan', url: '/uploads/sig/b.png' }),
    ).rejects.toThrow(/Unknown signature slot/);
  });

  it('replaces an existing signature for the same slot', async () => {
    await addSignature(42, {
      slotKey: 'hirer',
      name: 'Lim',
      url: '/uploads/sig/b.png',
      signedAt: '2026-08-02T00:00:00.000Z',
    });
    // Second query is the UPDATE; the first is the ownership/status read.
    const written = m.query.mock.calls.length;
    expect(written).toBe(2);
    expect(m.query.mock.calls[1][0]).toContain('SET signatures = @signatures');
  });

  it('returns null when the voucher is no longer DRAFT', async () => {
    m.query.mockResolvedValueOnce({ recordset: [{ ...ROW, status: 'SIGNED' }] });
    expect(
      await addSignature(42, { slotKey: 'hirer', name: 'Tan', url: '/uploads/sig/b.png' }),
    ).toBeNull();
  });
});

describe('listVoucherForms', () => {
  it('filters on job and creator and clamps the limit', async () => {
    m.query.mockResolvedValueOnce({ recordset: [ROW] });
    await listVoucherForms({ jobId: 'JOB-1', createdByMobileUserId: 'mu-1', limit: 9999 });
    const sqlText = m.query.mock.calls[0][0] as string;
    expect(sqlText).toContain('job_id = @job_id');
    expect(sqlText).toContain('created_by_mobile_user = @creator');
    expect(sqlText).toContain('TOP 500');
  });

  it('omits the WHERE clause with no filters', async () => {
    m.query.mockResolvedValueOnce({ recordset: [] });
    await listVoucherForms();
    expect(m.query.mock.calls[0][0]).not.toContain('WHERE');
  });
});
