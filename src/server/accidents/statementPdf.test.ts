import { randomBytes } from 'crypto';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
const r = vi.hoisted(() => ({ render: vi.fn(async () => new Uint8Array([37, 80, 68, 70])) }));
vi.mock('./pdf/render', () => ({ renderSasPdf: r.render }));
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { sasDraftSchema } from '@/lib/accidents/sasForm';
import { onSql, resetDb } from './__fixtures__/fakeDb';
import { AccidentError } from './errors';
import { EMPTY_STORED, mergeAndSeal } from './reportCodec';
import { ensureStatementPdf, maskedStatementPdf, readStatementPdf, type PdfDeps } from './statementPdf';

const SIG = Buffer.from('png-bytes');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));

function row(over: Record<string, unknown> = {}) {
  const { form, driver } = mergeAndSeal(EMPTY_STORED, null, sasDraftSchema.parse(fullForm()), 'r1');
  const formData = JSON.stringify(form);
  const formSha256 = sha(Buffer.from(`${formData}\n${driver ? driver.blob.toString('hex') : ''}`));
  return {
    id: 'r1', case_id: 'a1', status: 'SIGNED', form_data: formData, driver_nric_enc: driver?.blob, nric_key_id: driver?.keyId,
    signatures: JSON.stringify({ reportId: 'r1', formSha256, entries: [
      { role: 'DRIVER', url: '/uploads/breakdown-photos/unlinked/mu/d.png', sha256: sha(SIG), signedAt: '2026-10-23T01:00:00.000Z' },
      { role: 'WITNESS', name: 'Ahmad', signedAt: '2026-10-23T01:00:00.000Z' },
    ] }),
    pdf_url: null, signed_at: new Date(), revision: 2, ...over,
  };
}

let deps: PdfDeps;
beforeEach(() => {
  resetDb();
  vi.stubEnv('ACCIDENT_PII_KEY', randomBytes(32).toString('base64'));
  deps = { load: vi.fn(async (u: string) => (u.endsWith('d.png') ? SIG : Buffer.from('img'))), store: vi.fn(async (k: string) => `/uploads/${k}`) };
  onSql(/SELECT pdf_url, status FROM fc_accident_reports/, (i) => [{ pdf_url: `/uploads/accident-reports/a1/r1/${String(i.id) === 'r1' ? 'x' : 'y'}.pdf`, status: 'SIGNED' }]);
});

const header = { incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A' };

describe('ensureStatementPdf', () => {
  it('renders with the full NRIC and verified signature, stores it in the refused bucket, returns the winner', async () => {
    await setRowSelect(row());
    const url = await ensureStatementPdf('r1', header, deps);
    expect(url).toBe('/uploads/accident-reports/a1/r1/x.pdf');
    const key = (deps.store as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(key).toMatch(/^accident-reports\/a1\/r1\/[0-9a-f-]{36}\.pdf$/);
    const [layout, images] = r.render.mock.calls[0] as unknown as [unknown, { signatures: unknown[] }];
    expect(JSON.stringify(layout)).toContain('S1234567D');
    expect(images.signatures[1]).toEqual(SIG);
  });

  it('reuses a stored PDF', async () => {
    await setRowSelect(row({ pdf_url: '/uploads/accident-reports/a1/r1/old.pdf' }));
    expect(await ensureStatementPdf('r1', header, deps)).toBe('/uploads/accident-reports/a1/r1/old.pdf');
    expect(r.render).not.toHaveBeenCalled();
  });

  it('refuses a draft, and a signature image that changed after signing', async () => {
    await setRowSelect(row({ status: 'DRAFT' }));
    expect(await code(ensureStatementPdf('r1', header, deps))).toBe('NOT_DRAFT');
    await setRowSelect(row());
    deps.load = vi.fn(async () => Buffer.from('swapped'));
    expect(await code(ensureStatementPdf('r1', header, deps))).toBe('CONFLICT');
  });
});

describe('ensureStatementPdf — only this statement\'s own files are read', () => {
  it('skips a sketch or photo outside the report folder', async () => {
    const base = row();
    const form = JSON.parse(base.form_data as string);
    form.sketch = { ...form.sketch, url: '/uploads/accident-reports/r2/mu/ic.jpg' };
    const formData = JSON.stringify(form);
    const env = JSON.parse(base.signatures as string);
    const formSha256 = sha(Buffer.from(`${formData}\n${(base.driver_nric_enc as Buffer).toString('hex')}`));
    await setRowSelect({ ...base, form_data: formData, signatures: JSON.stringify({ ...env, formSha256 }) });
    onSql(/FROM fc_accident_attachments/, [
      { id: 'x1', kind: 'PHOTO', url: '/uploads/accident-reports/r2/mu/p.jpg', created_at: new Date(0) },
      { id: 'x2', kind: 'PHOTO', url: '/uploads/accident-reports/r1/mu/p.jpg', created_at: new Date(0) },
    ]);
    await ensureStatementPdf('r1', header, deps);
    const loaded = (deps.load as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(loaded).toContain('/uploads/accident-reports/r1/mu/p.jpg');
    expect(loaded.some((u: string) => u.includes('/r2/'))).toBe(false);
  });
});

describe('maskedStatementPdf (everyone without reveal-nric, mobile, the driver)', () => {
  const rep = { id: 'r1', caseId: 'a1', status: 'SIGNED' as const };

  it('renders with masked NRICs, caches it in the statement folder and never prints a clear NRIC', async () => {
    await setRowSelect(row());
    deps.load = vi.fn(async (u: string) => (u.endsWith('d.png') ? SIG : null));
    const bytes = await maskedStatementPdf(rep, header, deps);
    expect(bytes).toEqual(Buffer.from([37, 80, 68, 70]));
    const [layout] = r.render.mock.calls[0] as unknown as [unknown];
    expect(JSON.stringify(layout)).not.toContain('S1234567D');
    expect(JSON.stringify(layout)).toContain('S****567D');
    expect((deps.store as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe('accident-reports/a1/r1/masked.pdf');
  });

  it('reuses the cached masked copy', async () => {
    r.render.mockClear();
    deps.load = vi.fn(async (u: string) => (u === '/uploads/accident-reports/a1/r1/masked.pdf' ? Buffer.from('%PDF-masked') : null));
    expect(await maskedStatementPdf(rep, header, deps)).toEqual(Buffer.from('%PDF-masked'));
    expect(r.render).not.toHaveBeenCalled();
  });

  it('refuses an unsigned statement', async () => {
    expect(await code(maskedStatementPdf({ ...rep, status: 'DRAFT' as const }, header, deps))).toBe('NOT_DRAFT');
  });
});

describe('the signature envelope is bound to this statement and its signed form (M3)', () => {
  it('refuses an envelope from another report, or a form changed after signing', async () => {
    const good = row();
    const env = JSON.parse(good.signatures as string);
    await setRowSelect({ ...good, signatures: JSON.stringify({ ...env, reportId: 'r2' }) });
    expect(await code(ensureStatementPdf('r1', header, deps))).toBe('CONFLICT');
    await setRowSelect({ ...good, form_data: (good.form_data as string).replace('Tan Ah Kow', 'Someone Else') });
    expect(await code(ensureStatementPdf('r1', header, deps))).toBe('CONFLICT');
    await setRowSelect({ ...good, signatures: JSON.stringify({ formSha256: env.formSha256, entries: env.entries }) });
    expect(await code(ensureStatementPdf('r1', header, deps))).toBe('CONFLICT');
    expect(r.render).not.toHaveBeenCalled();
  });
});

describe('readStatementPdf', () => {
  const rep = (pdfUrl: string | null) => ({ id: 'r1', caseId: 'a1', pdfUrl });
  it("only reads a server-issued PDF in the statement's own folder", async () => {
    expect(await readStatementPdf(rep('/uploads/voucher-forms/1/x.pdf'), deps)).toBeNull();
    expect(await readStatementPdf(rep(null), deps)).toBeNull();
    expect(await readStatementPdf(rep('/uploads/accident-reports/a1/r2/x.pdf'), deps)).toBeNull();
    expect(await readStatementPdf(rep('/uploads/accident-reports/a1/r1/x.pdf'), deps)).toEqual(Buffer.from('img'));
  });
});

async function setRowSelect(stored: Record<string, unknown>) {
  r.render.mockClear();
  onSql(/SELECT id, case_id, status, form_data/, [stored]);
}
