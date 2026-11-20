import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ warn: vi.fn(), consume: vi.fn() }));
vi.mock('./guard', () => ({ recordPreOpenWarning: m.warn }));
vi.mock('./consume', () => ({ consumePreOpen: m.consume }));

import type { PreOpenGuard } from './guard';
import { settlePreOpenHandover, type HandoverSettlement } from './settle';

const STATE = { plate: 'SBA1234A', kind: 'VALID', checkId: 'c1', ref: 'POC-2026-00012', status: 'QC_PASSED' };
const guardOf = (over: Record<string, unknown> = {}): PreOpenGuard =>
  ({ ok: true, state: STATE, mode: null, override: null, handoverRef: null, ...over }) as never;
const ACTOR = { userId: 4 };
const CHECK_OUT: HandoverSettlement = {
  where: 'Rental check-out', plate: 'SBA1234A', ref: 'event:41', jobKeyed: true, kind: 'RENTAL_CHECK_OUT', actor: ACTOR,
};

beforeEach(() => vi.clearAllMocks());

describe('settlePreOpenHandover', () => {
  it.each([
    ['a blocked guard', { ok: false, response: {} } as never],
    ['nothing applies (flag off, schema absent)', guardOf({ state: null })],
    ['the same hand-over recorded at a second point', guardOf({ state: { ...STATE, kind: 'SAME_HANDOVER' } })],
  ])('%s: nothing is written', async (_label, guard) => {
    await settlePreOpenHandover(guard, CHECK_OUT);
    expect(m.warn).not.toHaveBeenCalled();
    expect(m.consume).not.toHaveBeenCalled();
  });

  it('a clear hand-over consumes the pass on its own key', async () => {
    await settlePreOpenHandover(guardOf(), CHECK_OUT);
    expect(m.consume).toHaveBeenCalledWith({ plate: 'SBA1234A', kind: 'RENTAL_CHECK_OUT', ref: 'event:41', actor: ACTOR, guardKind: 'VALID' });
    expect(m.warn).not.toHaveBeenCalled();
  });

  it('a verified job keys the hand-over when the point is job-keyed', async () => {
    await settlePreOpenHandover(guardOf({ handoverRef: 'job:cdet9' }), CHECK_OUT);
    expect(m.consume.mock.calls[0][0].ref).toBe('job:cdet9');
  });

  it('an exchange is never job-keyed, even when the guard verified a job', async () => {
    await settlePreOpenHandover(guardOf({ handoverRef: 'job:cdet9' }), { ...CHECK_OUT, jobKeyed: false, ref: 'exchange:EX-1', kind: 'EXCHANGE' });
    expect(m.consume.mock.calls[0][0]).toMatchObject({ ref: 'exchange:EX-1', kind: 'EXCHANGE' });
  });

  it('a manager override consumes as OVERRIDE', async () => {
    const guard = guardOf({ mode: 'block', override: { reason: 'Customer cannot wait' }, state: { ...STATE, kind: 'NOT_PASSED', status: 'IN_PREP' } });
    await settlePreOpenHandover(guard, CHECK_OUT);
    expect(m.consume.mock.calls[0][0]).toMatchObject({ kind: 'OVERRIDE', guardKind: 'NOT_PASSED' });
  });

  it('warn mode: records that the vehicle was handed over, and does not consume', async () => {
    const guard = guardOf({ mode: 'warn', handoverRef: 'job:cdet9', state: { ...STATE, kind: 'NOT_PASSED', status: 'IN_PREP' } });
    await settlePreOpenHandover(guard, { ...CHECK_OUT, where: 'Mobile Delivered', ref: 'job:j1', kind: 'DELIVERED' });
    expect(m.warn).toHaveBeenCalledWith(guard, ACTOR, { where: 'Mobile Delivered', ref: 'job:cdet9' }, { handedOver: true });
    expect(m.consume).not.toHaveBeenCalled();
  });
});
