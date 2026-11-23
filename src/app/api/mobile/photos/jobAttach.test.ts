import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  events: [] as string[],
  jobRow: null as Record<string, unknown> | null,
  assigned: true,
  mergeUrls: vi.fn(),
  appendVisit: vi.fn(),
  mergeChecklist: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction {
    begin = async () => { m.events.push('begin'); };
    commit = async () => { m.events.push('commit'); };
    rollback = async () => { m.events.push('rollback'); };
    request() {
      const req = {
        input: () => req,
        query: async (text: string) => {
          m.events.push(/UPDLOCK, HOLDLOCK/.test(text) ? 'lock-job' : 'query');
          return { recordset: m.jobRow ? [m.jobRow] : [] };
        },
      };
      return req;
    }
  }
  return { getPool: vi.fn(async () => ({})), sql: { Transaction, NVarChar: () => ({}) } };
});
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: m.mergeUrls,
  appendVisitPhotos: m.appendVisit,
  mergeChecklistPhotos: m.mergeChecklist,
}));
vi.mock('@/server/mobile/jobAccessRule', () => ({
  JOB_ACCESS_COLUMNS: 'j.workshop_scopes',
  bindJobAccessCaller: (req: unknown) => req,
  isCallerAssignedToJob: () => m.assigned,
}));

import { attachJobPhoto, parseJobPhotoGroup } from './jobAttach';

const CALLER = { id: 'mu-1', email: 'ccr@gbcr.com.sg', fullName: 'Ccr One' };
const URL = '/uploads/breakdown-photos/unlinked/mu-1/ph_1.jpg';

beforeEach(() => {
  vi.clearAllMocks();
  m.events.length = 0;
  m.jobRow = { workshop_scopes: '[]' };
  m.assigned = true;
});

describe('parseJobPhotoGroup', () => {
  it('knows the visit and the form’s tagged groups, and nothing else', () => {
    expect(['visit', 'replacement', 'front', 'back', 'obu'].map(parseJobPhotoGroup)).toEqual(['visit', 'replacement', 'front', 'back', 'obu']);
    expect([' replacement ', 'boot', '', null, 3].map(parseJobPhotoGroup)).toEqual(['replacement', null, null, null, null]);
  });
});

describe('attachJobPhoto', () => {
  it('puts a visit photo on the job’s list and the caller’s visit, under one lock on the job row', async () => {
    await expect(attachJobPhoto('job-7', CALLER, 'visit', URL)).resolves.toBe('attached');
    expect(m.events).toEqual(['begin', 'lock-job', 'commit']);
    const tx = m.mergeUrls.mock.calls[0][2];
    expect(m.mergeUrls).toHaveBeenCalledWith('job-7', [URL], tx);
    expect(m.appendVisit).toHaveBeenCalledWith('job-7', { fullName: 'Ccr One', email: 'ccr@gbcr.com.sg' }, [URL], tx);
    expect(m.mergeChecklist).not.toHaveBeenCalled();
  });

  it('puts a tagged photo on the job’s list and its group', async () => {
    await expect(attachJobPhoto('job-7', CALLER, 'replacement', URL)).resolves.toBe('attached');
    expect(m.mergeUrls).toHaveBeenCalledWith('job-7', [URL], expect.anything());
    expect(m.mergeChecklist).toHaveBeenCalledWith('job-7', { replacement: [URL] }, expect.anything());
    expect(m.appendVisit).not.toHaveBeenCalled();
  });

  it.each([
    ['a caller who is not on the job', () => { m.assigned = false; }],
    ['a job that does not exist', () => { m.jobRow = null; }],
  ])('writes nothing for %s', async (_label, arrange) => {
    arrange();
    await expect(attachJobPhoto('job-7', CALLER, 'visit', URL)).resolves.toBe('not-on-job');
    expect(m.events).toEqual(['begin', 'lock-job', 'rollback']);
    expect(m.mergeUrls).not.toHaveBeenCalled();
  });

  it('rolls back and passes the error on when a write fails', async () => {
    m.mergeChecklist.mockRejectedValue(new Error('deadlock'));
    await expect(attachJobPhoto('job-7', CALLER, 'front', URL)).rejects.toThrow('deadlock');
    expect(m.events).toEqual(['begin', 'lock-job', 'rollback']);
  });
});
