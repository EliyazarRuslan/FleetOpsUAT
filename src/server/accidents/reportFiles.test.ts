import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, db, onSql, resetDb } from './__fixtures__/fakeDb';
import { AccidentError } from './errors';
import { attachSketch, getReportAttachment, listReportAttachments, setReportPdf } from './reportFiles';

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));
const LOCK = /FROM fc_accident_reports WITH \(UPDLOCK, HOLDLOCK\)/;
const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1', case_id: 'a1', status: 'DRAFT', form_data: JSON.stringify({ sketch: { mode: 'DRAWN', circumstances: 'x' } }),
  driver_nric_enc: null, nric_key_id: null, signatures: null, pdf_url: null, revision: 3, ...over,
});

beforeEach(() => resetDb());

describe('attachSketch', () => {
  it('sets the sketch file + mode on a draft, keeping the story, and bumps the revision', async () => {
    onSql(LOCK, [row()]);
    const out = await attachSketch('r1', { url: '/uploads/accident-reports/r1/mu/s1.png', mode: 'DRAWN' });
    expect(out).toEqual({ revision: 4 });
    const upd = callsMatching(/UPDATE fc_accident_reports SET form_data/)[0];
    expect(JSON.parse(String(upd.inputs.form)).sketch).toEqual({ mode: 'DRAWN', circumstances: 'x', url: '/uploads/accident-reports/r1/mu/s1.png' });
    expect(upd.inputs.sketch).toBe('/uploads/accident-reports/r1/mu/s1.png');
    expect(db.commits).toBe(1);
  });

  it('refuses a signed statement and a non-upload url', async () => {
    onSql(LOCK, [row({ status: 'SIGNED' })]);
    expect(await code(attachSketch('r1', { url: '/uploads/accident-reports/r1/mu/a.png', mode: 'PHOTO' }))).toBe('NOT_DRAFT');
    expect(await code(attachSketch('r1', { url: 'https://evil/x.png', mode: 'PHOTO' }))).toBe('INVALID');
  });

  it("refuses a file outside this statement's own folder", async () => {
    onSql(LOCK, [row()]);
    expect(await code(attachSketch('r1', { url: '/uploads/accident-reports/r2/mu/ic.jpg', mode: 'PHOTO' }))).toBe('INVALID');
    expect(await code(attachSketch('r1', { url: '/uploads/accident-reports/a1/r1/x.pdf', mode: 'PHOTO' }))).toBe('INVALID');
  });
});

describe('setReportPdf', () => {
  it('stamps the pdf once on a signed statement and returns the winner', async () => {
    onSql(/SELECT pdf_url, status FROM fc_accident_reports/, [{ pdf_url: '/uploads/accident-reports/r1/p.pdf', status: 'SIGNED' }]);
    expect(await setReportPdf('r1', '/uploads/accident-reports/r1/p.pdf')).toBe('/uploads/accident-reports/r1/p.pdf');
    const upd = callsMatching(/UPDATE fc_accident_reports SET pdf_url/)[0];
    expect(upd.sql).toContain("status = 'SIGNED' AND pdf_url IS NULL");
  });
});

describe('report attachments', () => {
  it('lists only this statement’s live attachments', async () => {
    onSql(/FROM fc_accident_attachments/, [{ id: 'x1', report_id: 'r1', kind: 'PHOTO', url: '/uploads/a.jpg', link_url: null, file_name: 'a.jpg', content_type: 'image/jpeg', sha256: null, created_at: new Date(0) }]);
    const list = await listReportAttachments('r1');
    expect(list).toHaveLength(1);
    const q = callsMatching(/FROM fc_accident_attachments/)[0];
    expect(q.sql).toContain('report_id = @rid');
    expect(q.sql).toContain('deleted_at IS NULL');
  });

  it('getReportAttachment scopes the file to the statement', async () => {
    await getReportAttachment('r1', 'x1');
    expect(callsMatching(/FROM fc_accident_attachments/)[0].inputs).toMatchObject({ rid: 'r1', id: 'x1' });
  });
});
