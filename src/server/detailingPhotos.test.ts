import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  photoUrls: null as string | null,
  rowExists: true,
  failUpdate: false,
  queries: [] as { text: string; inputs: Record<string, unknown> }[],
  tx: { begin: vi.fn(), commit: vi.fn(), rollback: vi.fn() },
}));

vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input(name: string, _t: unknown, value: unknown) { inputs[name] = value; return req; },
      async query(text: string) {
        state.queries.push({ text, inputs });
        if (text.includes('SELECT photo_urls')) {
          return { recordset: state.rowExists ? [{ photo_urls: state.photoUrls }] : [] };
        }
        if (state.failUpdate) throw new Error('write failed');
        return { recordset: [], rowsAffected: [1] };
      },
    };
    return req;
  };
  return {
    getPool: async () => ({}),
    getReadPool: async () => ({}),
    sql: {
      NVarChar: Object.assign(() => 'NVarChar', { MAX: 'MAX' }),
      MAX: 'MAX',
      Transaction: vi.fn().mockImplementation(function TransactionImpl() { return state.tx; }),
      Request: vi.fn().mockImplementation(function RequestImpl() { return makeRequest(); }),
    },
  };
});

import { replaceDetailingJobPhotoUrl, replacePhotoUrl } from './detailingPhotos';

const OLD = '/uploads/voucher-forms/7/old.pdf';
const NEW = '/uploads/voucher-forms/7/new.pdf';

beforeEach(() => {
  vi.clearAllMocks();
  state.queries.length = 0;
  state.photoUrls = null;
  state.rowExists = true;
  state.failUpdate = false;
  state.tx.begin.mockResolvedValue(undefined);
  state.tx.commit.mockResolvedValue(undefined);
  state.tx.rollback.mockResolvedValue(undefined);
});

/** This voucher's issued PDFs (the caller's rule — attach.ts passes isIssuedPdfOf). */
const OLDER = '/uploads/voucher-forms/7/older.pdf';
const OTHER = '/uploads/voucher-forms/9/other.pdf';
const ofVoucher7 = (u: string) => u.startsWith('/uploads/voucher-forms/7/');
const none = () => false;

describe('replacePhotoUrl', () => {
  it('puts the new url where the replaced one was and keeps everything else', () => {
    expect(replacePhotoUrl(['/a.jpg', OLD, '/b.jpg'], ofVoucher7, NEW)).toEqual(['/a.jpg', NEW, '/b.jpg']);
  });
  it('appends when nothing in the list is replaced', () => {
    expect(replacePhotoUrl(['/a.jpg'], none, NEW)).toEqual(['/a.jpg', NEW]);
    expect(replacePhotoUrl(['/a.jpg'], ofVoucher7, NEW)).toEqual(['/a.jpg', NEW]);
  });
  it('never duplicates the new url', () => {
    expect(replacePhotoUrl([NEW, OLD], ofVoucher7, NEW)).toEqual([NEW]);
    expect(replacePhotoUrl([NEW], none, NEW)).toEqual([NEW]);
  });
  it('drops every earlier PDF of this voucher (replays, interleaved issues) — job photos and other vouchers’ PDFs stay, in order', () => {
    expect(replacePhotoUrl(['/api/uploads/p1', OLDER, OTHER, OLD, '/api/uploads/p2'], ofVoucher7, NEW))
      .toEqual(['/api/uploads/p1', NEW, OTHER, '/api/uploads/p2']);
  });
});

describe('replaceDetailingJobPhotoUrl', () => {
  it('reads under UPDLOCK in a transaction and writes the replaced list in one parameterised update', async () => {
    state.photoUrls = JSON.stringify(['/api/uploads/p1', OLD, '/uploads/voucher-forms/9/other.pdf']);
    expect(await replaceDetailingJobPhotoUrl('job-1', NEW, ofVoucher7)).toBe(true);
    expect(state.queries[0].text).toMatch(/SELECT photo_urls FROM fc_detailing_jobs WITH \(UPDLOCK, HOLDLOCK\) WHERE id = @id/);
    const update = state.queries.find((q) => q.text.includes('UPDATE fc_detailing_jobs'));
    expect(update?.text).toMatch(/SET photo_urls = @photo_urls/);
    expect(update?.inputs).toMatchObject({ id: 'job-1' });
    expect(JSON.parse(String(update?.inputs.photo_urls))).toEqual(['/api/uploads/p1', NEW, '/uploads/voucher-forms/9/other.pdf']);
    expect(state.tx.commit).toHaveBeenCalledTimes(1);
    expect(state.tx.rollback).not.toHaveBeenCalled();
  });

  it('two earlier PDFs of this voucher: one write leaves only the new one, photos and the other voucher’s PDF in order', async () => {
    state.photoUrls = JSON.stringify([OLDER, '/api/uploads/p1', OTHER, OLD, '/api/uploads/p2']);
    expect(await replaceDetailingJobPhotoUrl('job-1', NEW, ofVoucher7)).toBe(true);
    const updates = state.queries.filter((q) => q.text.includes('UPDATE fc_detailing_jobs'));
    expect(updates).toHaveLength(1);
    expect(JSON.parse(String(updates[0].inputs.photo_urls))).toEqual([NEW, '/api/uploads/p1', OTHER, '/api/uploads/p2']);
    expect(state.tx.begin).toHaveBeenCalledTimes(1);
    expect(state.tx.commit).toHaveBeenCalledTimes(1);
  });

  it('no write when the list already holds the new url only (replay)', async () => {
    state.photoUrls = JSON.stringify(['/api/uploads/p1', NEW]);
    expect(await replaceDetailingJobPhotoUrl('job-1', NEW, ofVoucher7)).toBe(true);
    expect(state.queries.some((q) => q.text.includes('UPDATE'))).toBe(false);
    expect(state.tx.commit).toHaveBeenCalledTimes(1);
  });

  it('false when the job row is gone', async () => {
    state.rowExists = false;
    expect(await replaceDetailingJobPhotoUrl('job-1', NEW, none)).toBe(false);
    expect(state.queries.some((q) => q.text.includes('UPDATE'))).toBe(false);
  });

  it('rolls back and rethrows when the write fails', async () => {
    state.photoUrls = '[]';
    state.failUpdate = true;
    await expect(replaceDetailingJobPhotoUrl('job-1', NEW, none)).rejects.toThrow('write failed');
    expect(state.tx.rollback).toHaveBeenCalledTimes(1);
    expect(state.tx.commit).not.toHaveBeenCalled();
  });
});
