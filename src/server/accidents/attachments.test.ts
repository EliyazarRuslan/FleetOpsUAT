import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, db, onSql, resetDb } from './__fixtures__/fakeDb';
import { addAttachment, listAttachments, removeAttachment } from './attachments';
import { AccidentError } from './errors';

const actor = { mobileUserId: 'mu-1' };
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));
const REPORT_LOCK = /FROM fc_accident_reports WITH \(UPDLOCK\)/;

beforeEach(() => {
  resetDb();
  onSql(/FROM fc_accident_cases WITH \(UPDLOCK\)/, [{ id: 'a1' }]);
});

describe('addAttachment', () => {
  it('stores an uploaded file with an ATTACHMENT event', async () => {
    const out = await addAttachment('a1', { kind: 'PHOTO', url: '/uploads/accidents/p1.jpg', fileName: 'p1.jpg' }, actor);
    const ins = callsMatching(/INSERT INTO fc_accident_attachments/)[0];
    expect(ins.inputs).toMatchObject({ id: out.id, case_id: 'a1', kind: 'PHOTO', url: '/uploads/accidents/p1.jpg', link_url: null, mobile: 'mu-1' });
    expect(callsMatching(/INSERT INTO fc_accident_events/)[0].inputs).toMatchObject({ kind: 'ATTACHMENT', to_value: 'PHOTO', note: 'p1.jpg' });
    expect(db.commits).toBe(1);
  });

  it('links to a draft report on the same case only', async () => {
    onSql(REPORT_LOCK, [{ status: 'DRAFT' }]);
    expect(await code(addAttachment('a1', { kind: 'IC_DL', url: '/uploads/a.jpg', reportId: 'r1' }, actor))).toBe('ok');
    expect(callsMatching(REPORT_LOCK)[0].inputs).toMatchObject({ rid: 'r1', cid: 'a1' });
    onSql(REPORT_LOCK, [{ status: 'SIGNED' }]);
    expect(await code(addAttachment('a1', { kind: 'IC_DL', url: '/uploads/a.jpg', reportId: 'r1' }, actor))).toBe('NOT_DRAFT');
    onSql(REPORT_LOCK, []);
    expect(await code(addAttachment('a1', { kind: 'IC_DL', url: '/uploads/a.jpg', reportId: 'r9' }, actor))).toBe('INVALID');
  });

  it('rejects files outside /uploads/ and unknown cases', async () => {
    expect(await code(addAttachment('a1', { kind: 'PHOTO', url: 'https://x.test/a.jpg' } as never, actor))).toBe('INVALID');
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK\)/, []);
    expect(await code(addAttachment('zz', { kind: 'PHOTO', url: '/uploads/a.jpg' }, actor))).toBe('NOT_FOUND');
  });
});

describe('removeAttachment', () => {
  const ATT = /FROM fc_accident_attachments a/;

  it('soft-deletes and logs', async () => {
    onSql(ATT, [{ case_id: 'a1', kind: 'PHOTO', report_status: null }]);
    await removeAttachment('t1', actor);
    expect(callsMatching(/UPDATE fc_accident_attachments SET deleted_at = GETDATE\(\)/)).toHaveLength(1);
    expect(callsMatching(/INSERT INTO fc_accident_events/)[0].inputs).toMatchObject({ kind: 'ATTACHMENT', from_value: 'PHOTO', to_value: null });
  });

  it('a signed or void statement keeps its attachments', async () => {
    onSql(ATT, [{ case_id: 'a1', kind: 'PHOTO', report_status: 'SIGNED' }]);
    expect(await code(removeAttachment('t1', actor))).toBe('NOT_DRAFT');
    onSql(ATT, [{ case_id: 'a1', kind: 'IC_DL', report_status: 'VOID' }]);
    expect(await code(removeAttachment('t1', actor))).toBe('NOT_DRAFT');
    expect(callsMatching(/UPDATE fc_accident_attachments SET deleted_at/)).toHaveLength(0);
    onSql(ATT, []);
    expect(await code(removeAttachment('t1', actor))).toBe('NOT_FOUND');
  });
});

describe('listAttachments', () => {
  it('maps live rows', async () => {
    onSql(/FROM fc_accident_attachments\s+WHERE case_id/, [{
      id: 't1', report_id: null, kind: 'VIDEO_LINK', url: null, link_url: 'https://x.test/v', file_name: null,
      content_type: null, sha256: null, created_at: new Date(0),
    }]);
    expect(await listAttachments('a1')).toEqual([{
      id: 't1', reportId: null, kind: 'VIDEO_LINK', url: null, linkUrl: 'https://x.test/v', fileName: null,
      contentType: null, sha256: null, createdAt: new Date(0),
    }]);
  });
});
