import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ resolveVisitEligibility: vi.fn(), recordJobAction: vi.fn() }));
vi.mock('./visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

import { enforceRunnerTier } from './runnerClaimTier';

const POOL = { request: vi.fn() } as unknown as Parameters<typeof enforceRunnerTier>[0];

const eligible = (allowed: string | null) => ({ facts: { ordinal: 6, startedAt: null, outcome: 'COMPLETED' }, allowed, reason: allowed ? null : 'Unlocks from your 5th visit of the day — this is visit 2.' });

beforeEach(() => {
  vi.clearAllMocks();
  m.recordJobAction.mockResolvedValue(undefined);
});

describe('enforceRunnerTier', () => {
  it('keeps an eligible tier', async () => {
    m.resolveVisitEligibility.mockResolvedValue(eligible('claim40'));
    expect(await enforceRunnerTier(POOL, { jobId: 'J', requested: 'TIER_3', ccrEmail: 'r@x.com', runnerName: 'Ravi' })).toBe('TIER_3');
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('lowers TIER_3 to TIER_2 and logs it', async () => {
    m.resolveVisitEligibility.mockResolvedValue(eligible('claim25'));
    expect(await enforceRunnerTier(POOL, { jobId: 'J', requested: 'TIER_3', ccrEmail: null, runnerName: 'Ravi' })).toBe('TIER_2');
    expect(m.resolveVisitEligibility).toHaveBeenCalledWith(POOL, 'J', { email: '', name: 'Ravi' });
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'CLAIM_TIER_ADJUSTED', reason: 'Major job claim $40 lowered to $25' }));
  });

  it('drops the tier when the claimant cannot be identified', async () => {
    expect(await enforceRunnerTier(POOL, { jobId: 'J', requested: 'TIER_2', ccrEmail: null, runnerName: '  ' })).toBeNull();
    expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
  });

  it('passes a tier-less claim straight through', async () => {
    expect(await enforceRunnerTier(POOL, { jobId: 'J', requested: null, ccrEmail: 'r@x.com', runnerName: null })).toBeNull();
    expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
  });
});
