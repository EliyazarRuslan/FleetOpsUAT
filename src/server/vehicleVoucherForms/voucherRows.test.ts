import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { findTemplate, mapRow, parseSentTo, parseSignatures, type VoucherRow } from './voucherRows';
import { issuedPdfUrlFor } from './pdfUrl';

const row: VoucherRow = {
  id: 42, voucher_type: 'rental-st-passenger', status: 'SIGNED', job_id: null, vehicle_number: 'SNB4821K', company: null,
  form_data: '{}', signatures: '[]', pdf_url: null, created_by_mobile_user: 'u1', created_by_name: 'Ahmad',
  created_at: '2026-10-21T01:00:00Z', updated_at: null, signed_at: null,
};

describe('customer copy stamp on the voucher DTO', () => {
  it('maps sent_at / sent_to when the columns exist', () => {
    const form = mapRow({ ...row, sent_at: '2026-10-21T06:05:00Z', sent_to: 'a@x.sg, b@y.sg' });
    expect(form.sentAt).toBe('2026-10-21T06:05:00.000Z');
    expect(form.sentTo).toEqual(['a@x.sg', 'b@y.sg']);
  });

  it('is empty before the migration or before any send', () => {
    expect(mapRow(row)).toMatchObject({ sentAt: null, sentTo: [] });
    expect(parseSentTo(null)).toEqual([]);
    expect(parseSentTo('a@x.sg,,b@y.sg,c@z.sg,d@w.sg')).toEqual(['a@x.sg', 'b@y.sg', 'c@z.sg']);
  });
});

describe('a job with no replacement vehicle (exchange)', () => {
  const sig = (slotKey: string) => ({ slotKey, name: 'Tim', url: `/uploads/${slotKey}.png`, signedAt: '2026-11-25T02:00:00Z' });
  const exchange = (signatures: object[], decision: string | null, status = 'DRAFT') => {
    const sigs = signatures as ReturnType<typeof sig>[];
    return mapRow({
      ...row, voucher_type: 'exchange-commercial', status, job_id: 'job-1', signatures: JSON.stringify(sigs),
      pdf_url: issuedPdfUrlFor(42, sigs), job_replacement_decision: decision,
    });
  };

  it('carries the job’s None decision as noReplacement; nothing for any other decision', () => {
    expect(exchange([], 'NONE').noReplacement).toBe(true);
    expect(exchange([], 'NEEDED')).not.toHaveProperty('noReplacement');
    expect(exchange([], null)).not.toHaveProperty('noReplacement');
    expect(mapRow(row)).not.toHaveProperty('noReplacement');
  });

  it('both customer stages signed on the interim PDF: not current — the phone offers the final issue (VF-000037)', () => {
    const both = [sig('cust-in-customer'), sig('cust-out-customer')];
    expect(exchange(both, 'NONE').pdfCurrent).toBe(false);
    // With a replacement the form still waits for its replacement stages: the interim PDF is current.
    expect(exchange(both, null).pdfCurrent).toBe(true);
    // One customer stage signed: still waiting, the interim PDF is current.
    expect(exchange([sig('cust-in-customer')], 'NONE').pdfCurrent).toBe(true);
  });
});

describe('a return-only job (every visit Returning of Vehicle — SNR995T)', () => {
  const sig = (slotKey: string) => ({ slotKey, name: 'Tim', url: `/uploads/${slotKey}.png`, signedAt: '2026-12-08T06:00:00Z' });
  const visits = (...scopes: string[]) => JSON.stringify(scopes.map((scope, i) => ({ workshop: 'ESTEEM (Vicom)', scope, seq: i + 2 })));
  const exchange = (signatures: object[], over: Partial<VoucherRow> = {}) => {
    const sigs = signatures as ReturnType<typeof sig>[];
    return mapRow({
      ...row, voucher_type: 'exchange-passenger', status: 'DRAFT', job_id: 'job-1', signatures: JSON.stringify(sigs),
      pdf_url: issuedPdfUrlFor(42, sigs), job_replacement_decision: null,
      job_scope: 'Returning of Vehicle', job_workshop_scopes: visits('Returning of Vehicle'), ...over,
    });
  };

  it('carries returnOnly; not for a job that collected first, nor when the job columns were not read', () => {
    expect(exchange([]).returnOnly).toBe(true);
    expect(exchange([], { job_scope: 'Servicing', job_workshop_scopes: visits('Servicing', 'Returning of Vehicle') })).not.toHaveProperty('returnOnly');
    expect(mapRow({ ...row, job_id: 'job-1' })).not.toHaveProperty('returnOnly');
  });

  it('both return stages signed on the interim PDF: not current — the final PDF is due', () => {
    const back = [sig('cust-out-customer'), sig('repl-in-customer')];
    expect(exchange(back).pdfCurrent).toBe(false);
    // One of them signed: still waiting, the interim PDF is current.
    expect(exchange([sig('cust-out-customer')]).pdfCurrent).toBe(true);
    // A job that collected first still waits for its check-in stages.
    expect(exchange(back, { job_scope: 'Servicing', job_workshop_scopes: visits('Servicing', 'Returning of Vehicle') }).pdfCurrent).toBe(true);
  });
});

describe('parseSignatures — sign-time hash (M1)', () => {
  it('keeps a well-formed sha256 and drops a malformed one', () => {
    const good = 'b'.repeat(64);
    const raw = JSON.stringify([
      { slotKey: 'a', name: 'A', url: '/uploads/a.png', signedAt: 'x', sha256: good },
      { slotKey: 'b', name: 'B', url: '/uploads/b.png', signedAt: 'x', sha256: 'nope' },
    ]);
    const [a, b] = parseSignatures(raw);
    expect(a.sha256).toBe(good);
    expect(b).not.toHaveProperty('sha256');
  });
});

describe('findTemplate — damage billing fields', () => {
  afterEach(() => vi.unstubAllEnvs());
  const closeKeys = (t: ReturnType<typeof findTemplate>) => t!.sections.find((s) => s.key === 'close')!.fields.map((f) => f.key);

  it('flag off: the registry template itself (no warning-lights question)', () => {
    expect(findTemplate('rental-st-passenger')).toBe(getVoucherTemplate('rental-st-passenger'));
  });

  it('flag on: the rental Close leg carries the warning-lights question; unknown ids are still null', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    expect(closeKeys(findTemplate('rental-st-passenger')).at(-1)).toBe('warningLights');
    expect(findTemplate('nope')).toBeNull();
  });

  it('a voucher saved on a removed form has no template (null, never a throw)', () => {
    expect(findTemplate('ccr-st-rental-passenger')).toBeNull();
    expect(findTemplate('swop-commercial')).toBeNull();
  });
});

describe('pdfCurrent — whether the stored PDF shows every signature (the send route\'s PDF_OUT_OF_DATE rule)', () => {
  const open = { slotKey: 'open-hirer', name: 'Lim', url: '/uploads/open.png', signedAt: '2026-11-17T02:00:00Z' };
  const close = { slotKey: 'close-hirer', name: 'Lim', url: '/uploads/close.png', signedAt: '2026-11-17T05:00:00Z' };
  const draftWith = (signatures: object[], pdfUrl: string | null) =>
    mapRow({ ...row, status: 'DRAFT', signatures: JSON.stringify(signatures), pdf_url: pdfUrl });
  const openPdf = issuedPdfUrlFor(42, [open]);

  it('SIGNED with a PDF: current', () => {
    expect(mapRow({ ...row, signatures: JSON.stringify([open, close]), pdf_url: '/uploads/voucher-forms/42/x.pdf' }).pdfCurrent).toBe(true);
  });

  it('DRAFT whose PDF was issued for exactly its signatures: current', () => {
    expect(draftWith([open], openPdf).pdfCurrent).toBe(true);
  });

  it('DRAFT signed again after its PDF was issued: behind', () => {
    expect(draftWith([open, close], openPdf).pdfCurrent).toBe(false);
  });

  it('DRAFT with signatures but no PDF: not current', () => {
    expect(draftWith([open], null).pdfCurrent).toBe(false);
  });

  it('nothing signed: not current', () => {
    expect(draftWith([], null).pdfCurrent).toBe(false);
    expect(mapRow({ ...row, status: 'VOID', signatures: JSON.stringify([open]), pdf_url: openPdf }).pdfCurrent).toBe(false);
  });
});

describe('findTemplate — pre-open template (gated accessor)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('resolves the pre-open id regardless of the pre-open flag (existing records keep rendering)', () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('damage billing on: the pre-open (CHECKLIST) is untouched; rentals still get warning lights', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
    const close = findTemplate('rental-st-passenger')!.sections.find((s) => s.key === 'close')!;
    expect(close.fields.map((f) => f.key)).toContain('warningLights');
  });
});
