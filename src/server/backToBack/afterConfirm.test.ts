import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  autoClaimScopeVisit: vi.fn(),
  stampMajorJobClaim: vi.fn(),
  recordReturnProgressEvent: vi.fn(),
  pushBackToBackCreated: vi.fn(),
  pushDetailingAdded: vi.fn(),
  logActionAudit: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: m.getPool }));
vi.mock('@/server/detailing/autoClaim', () => ({
  autoClaimScopeVisit: m.autoClaimScopeVisit,
  stampMajorJobClaim: m.stampMajorJobClaim,
}));
vi.mock('@/server/detailing/visitReturn', () => ({ recordReturnProgressEvent: m.recordReturnProgressEvent }));
vi.mock('@/server/events', () => ({
  pushBackToBackCreated: m.pushBackToBackCreated,
  pushDetailingAdded: m.pushDetailingAdded,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));

import { runBackToBackAfterCommit } from './afterConfirm';
import type { BackToBackConfirmed, BackToBackEffects } from './confirm';

const effects = (over: Partial<BackToBackEffects> = {}): BackToBackEffects => ({
  sourceJobId: 'job-1', sourceJobRef: 'CRSVC00042', bJobId: 'cbjob', bJobDate: '2026-12-02', visitSeq: 2,
  claimVisit: true, returnedScope: 'Returning of Vehicle', customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B',
  actualVehicle: 'SKC9012C', company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE', reasonLine: 'Replacement vehicle not on site',
  nowIso: '2026-12-02T02:00:00.000Z', majorJobClaim: null, numberOfDetail: null, ...over,
});

const confirmed = (over: Partial<BackToBackEffects> = {}): BackToBackConfirmed => ({
  ok: true, id: 77, bJobId: 'cbjob', actualVehicle: 'SKC9012C', replayed: false,
  writes: [{ kind: 'LEDGER_ROW_INSERTED', table: 'fc_back_to_back', id: 77 }],
  effects: effects(over),
});

const CALLER = { mobileUserId: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar', displayName: 'Ravi Kumar' };
const POOL = { request: vi.fn() };

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  m.getPool.mockResolvedValue(POOL);
  m.autoClaimScopeVisit.mockResolvedValue(undefined);
  m.recordReturnProgressEvent.mockResolvedValue(undefined);
  m.logActionAudit.mockResolvedValue(undefined);
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe('runBackToBackAfterCommit', () => {
  it('claims the trip once through the same helper as Return, for R’s visit', async () => {
    await runBackToBackAfterCommit(confirmed(), CALLER);
    expect(m.autoClaimScopeVisit).toHaveBeenCalledTimes(1);
    expect(m.autoClaimScopeVisit).toHaveBeenCalledWith({
      jobId: 'job-1', mobileUserId: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar', visitSeq: 2,
    });
  });

  it('stamps the major-job claim exactly as /return does, after the trip claim', async () => {
    await runBackToBackAfterCommit(confirmed({ majorJobClaim: 'TIER_12', numberOfDetail: 2 }), CALLER);
    expect(m.stampMajorJobClaim).toHaveBeenCalledTimes(1);
    expect(m.stampMajorJobClaim).toHaveBeenCalledWith({
      jobId: 'job-1', mobileUserId: 'mu-1', email: 'ravi@x.com', majorJobClaim: 'TIER_12', numberOfDetail: 2, visitSeq: 2,
    });
    expect(m.autoClaimScopeVisit.mock.invocationCallOrder[0]).toBeLessThan(m.stampMajorJobClaim.mock.invocationCallOrder[0]);
  });

  it.each([
    [{ majorJobClaim: 'TIER_25' }, { majorJobClaim: 'TIER_25', numberOfDetail: undefined }],
    [{ numberOfDetail: 3 }, { majorJobClaim: undefined, numberOfDetail: 3 }],
  ])('stamps with only one of the two fields (%o)', async (over, expected) => {
    await runBackToBackAfterCommit(confirmed(over), CALLER);
    expect(m.stampMajorJobClaim).toHaveBeenCalledWith(expect.objectContaining(expected));
  });

  it('does not stamp a major-job claim when neither field was sent', async () => {
    await runBackToBackAfterCommit(confirmed(), CALLER);
    expect(m.stampMajorJobClaim).not.toHaveBeenCalled();
  });

  it('a failing major-job stamp is logged; the rest still runs', async () => {
    m.stampMajorJobClaim.mockRejectedValue(new Error('rates down'));
    await runBackToBackAfterCommit(confirmed({ majorJobClaim: 'TIER_12' }), CALLER);
    expect(m.pushBackToBackCreated).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('does not claim when the visit was already claimed', async () => {
    await runBackToBackAfterCommit(confirmed({ claimVisit: false }), CALLER);
    expect(m.autoClaimScopeVisit).not.toHaveBeenCalled();
  });

  it('logs the MOBILE_RETURNED progress line on R’s job', async () => {
    await runBackToBackAfterCommit(confirmed(), CALLER);
    expect(m.recordReturnProgressEvent).toHaveBeenCalledWith(POOL, expect.objectContaining({
      jobId: 'job-1', nowIso: '2026-12-02T02:00:00.000Z',
    }));
    const remarks = m.recordReturnProgressEvent.mock.calls[0][1].remarks as string;
    expect(remarks).toContain('Vehicle returned: Returning of Vehicle — Ravi Kumar');
    expect(remarks).toContain('Back-To-Back');
    expect(remarks).toContain('SKC9012C');
  });

  it('emits backToBack:created for the office and detailing:added for B’s job', async () => {
    await runBackToBackAfterCommit(confirmed(), CALLER);
    expect(m.pushBackToBackCreated).toHaveBeenCalledWith({
      id: 77, sourceJobId: 'job-1', bJobId: 'cbjob', company: 'Acme Pte Ltd',
      customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B', actualVehicle: 'SKC9012C', reason: 'NOT_ON_SITE',
      reasonLine: 'Replacement vehicle not on site',
    });
    expect(m.pushDetailingAdded).toHaveBeenCalledWith(expect.objectContaining({
      id: 'cbjob', vehicleNumber: 'SKC9012C', timeSlot: 'WAITLIST', effectiveSlot: 'WAITLIST',
      movedToWaitlist: false, addedBy: 'Ravi Kumar', date: '2026-12-02',
    }));
  });

  it('audits the confirm with the list of writes', async () => {
    await runBackToBackAfterCommit(confirmed(), CALLER);
    expect(m.logActionAudit).toHaveBeenCalledTimes(1);
    const [actor, entry] = m.logActionAudit.mock.calls[0];
    expect(actor).toMatchObject({ userId: 0, email: 'ravi@x.com', fullName: 'Ravi Kumar' });
    expect(entry).toMatchObject({ action: 'CREATE', module: 'back-to-back', recordTable: 'fc_back_to_back', recordId: '77' });
    expect(JSON.parse(entry.newValue)).toEqual([{ kind: 'LEDGER_ROW_INSERTED', table: 'fc_back_to_back', id: 77 }]);
    expect(entry.summary).toContain('SNB1234A');
  });

  it('is best-effort: a failing claim is logged and the rest still runs', async () => {
    m.autoClaimScopeVisit.mockRejectedValue(new Error('claim down'));
    m.pushBackToBackCreated.mockImplementation(() => { throw new Error('socket down'); });
    await expect(runBackToBackAfterCommit(confirmed(), CALLER)).resolves.toBeUndefined();
    expect(m.pushDetailingAdded).toHaveBeenCalled();
    expect(m.logActionAudit).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it('does nothing on a replay (the original confirm already ran it)', async () => {
    await runBackToBackAfterCommit({ ...confirmed(), replayed: true, writes: [], effects: null }, CALLER);
    expect(m.autoClaimScopeVisit).not.toHaveBeenCalled();
    expect(m.pushBackToBackCreated).not.toHaveBeenCalled();
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });
});
