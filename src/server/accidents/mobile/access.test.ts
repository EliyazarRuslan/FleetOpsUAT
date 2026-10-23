import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getReport: vi.fn(), findReportIdByClientId: vi.fn(), callerJobAccess: vi.fn(),
}));
vi.mock('@/server/accidents/reports', () => ({ getReport: m.getReport, findReportIdByClientId: m.findReportIdByClientId }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({ request: () => ({}) }) }));

import { AccidentError } from '../errors';
import { loadMobileReport, mobileMayAccess, parseReportRef } from './access';

const me = { id: 'mu-1', email: 'a@x.com', fullName: 'Ahmad', role: 'ccr' };
const view = (over: Record<string, unknown> = {}) => ({ id: 'cabc12345', createdByMobileUserId: 'mu-1', form: {}, ...over });
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));

beforeEach(() => {
  vi.clearAllMocks();
  m.getReport.mockResolvedValue(view());
  m.callerJobAccess.mockResolvedValue('OK');
});

describe('parseReportRef', () => {
  it('server ids and client refs; anything else is null', () => {
    expect(parseReportRef('cmh2x9k0a1b2c3d4e5f6a7b8')).toEqual({ kind: 'id', value: 'cmh2x9k0a1b2c3d4e5f6a7b8' });
    expect(parseReportRef('cr-0f8fad5b-d9cb-469f-a165-70867728950e')).toEqual({ kind: 'client', value: '0f8fad5b-d9cb-469f-a165-70867728950e' });
    for (const bad of ['', 'x', '../etc', 'cr-not-a-uuid', 'c' + 'a'.repeat(80)]) expect(parseReportRef(bad)).toBeNull();
  });
});

describe('mobileMayAccess', () => {
  it('the creator always; a teammate only on a job report they are assigned to', () => {
    expect(mobileMayAccess({ createdBy: 'mu-1', origin: undefined }, 'mu-1', null)).toBe(true);
    expect(mobileMayAccess({ createdBy: 'mu-2', origin: { kind: 'STANDALONE' } }, 'mu-1', null)).toBe(false);
    expect(mobileMayAccess({ createdBy: 'mu-2', origin: { kind: 'JOB', id: 'j1' } }, 'mu-1', 'OK')).toBe(true);
    expect(mobileMayAccess({ createdBy: 'mu-2', origin: { kind: 'JOB', id: 'j1' } }, 'mu-1', 'NOT_ASSIGNED')).toBe(false);
    expect(mobileMayAccess({ createdBy: 'mu-2', origin: { kind: 'RECOVERY', id: 'b1' } }, 'mu-1', null)).toBe(false);
    expect(mobileMayAccess({ createdBy: null, origin: undefined }, 'mu-1', null)).toBe(false);
  });
});

describe('loadMobileReport', () => {
  it('returns the creator’s statement', async () => {
    expect((await loadMobileReport('cabc12345', me))?.id).toBe('cabc12345');
    expect(m.callerJobAccess).not.toHaveBeenCalled();
  });

  it('resolves a client ref to the caller’s own synced draft', async () => {
    m.findReportIdByClientId.mockResolvedValue('cabc12345');
    await loadMobileReport('cr-0f8fad5b-d9cb-469f-a165-70867728950e', me);
    expect(m.findReportIdByClientId).toHaveBeenCalledWith('mu-1', '0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(m.getReport).toHaveBeenCalledWith('cabc12345');
  });

  it('NOT_FOUND for an unsynced client ref, a bad ref, someone else’s report', async () => {
    m.findReportIdByClientId.mockResolvedValue(null);
    expect(await code(loadMobileReport('cr-0f8fad5b-d9cb-469f-a165-70867728950e', me))).toBe('NOT_FOUND');
    expect(await code(loadMobileReport('../x', me))).toBe('NOT_FOUND');
    m.getReport.mockResolvedValue(view({ createdByMobileUserId: 'mu-2', form: { origin: { kind: 'STANDALONE' } } }));
    expect(await code(loadMobileReport('cabc12345', me))).toBe('NOT_FOUND');
  });

  it('a job teammate is checked against the job assignment', async () => {
    m.getReport.mockResolvedValue(view({ createdByMobileUserId: 'mu-2', form: { origin: { kind: 'JOB', id: 'j1' } } }));
    expect((await loadMobileReport('cabc12345', me))?.id).toBe('cabc12345');
    expect(m.callerJobAccess).toHaveBeenCalledWith(expect.anything(), 'j1', me);
    m.callerJobAccess.mockResolvedValue('NOT_ASSIGNED');
    expect(await code(loadMobileReport('cabc12345', me))).toBe('NOT_FOUND');
  });
});
