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
import { ensureStatementPdf, readStatementPdf, type PdfDeps } from './statementPdf';

const SIG = Buffer.from('png-bytes');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));

function row(over: Record<string, unknown> = {}) {
  const { form, driver } = mergeAndSeal(EMPTY_STORED, null, sasDraftSchema.parse(fullForm()), 'r1');
  return {
    id: 'r1', case_id: 'a1', status: 'SIGNED', form_data: JSON.stringify(form), driver_nric_enc: driver?.blob, nric_key_id: driver?.keyId,
    signatures: JSON.stringify({ formSha256: 'f', entries: [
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
    const layout = r.render.mock.calls[0][0] as { blocks: Array<{ rows: Array<[string, string]> }> };
    expect(JSON.stringify(layout)).toContain('S1234567D');
    expect((r.render.mock.calls[0][1] as { signatures: unknown[] }).signatures[1]).toEqual(SIG);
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

describe('readStatementPdf', () => {
  it('only reads server-issued accident PDF urls', async () => {
    expect(await readStatementPdf('/uploads/voucher-forms/1/x.pdf', deps)).toBeNull();
    expect(await readStatementPdf(null, deps)).toBeNull();
    expect(await readStatementPdf('/uploads/accident-reports/a1/r1/x.pdf', deps)).toEqual(Buffer.from('img'));
  });
});

async function setRowSelect(stored: Record<string, unknown>) {
  r.render.mockClear();
  onSql(/SELECT id, case_id, status, form_data/, [stored]);
}
