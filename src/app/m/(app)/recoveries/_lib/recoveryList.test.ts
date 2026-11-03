import { describe, expect, it } from 'vitest';
import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';
import {
  LEAD_ACTION_TOAST,
  RECOVERY_COPY,
  groupPool,
  leadSheetSubtitle,
  poolBand,
  recoveryTapAction,
  sortPool,
} from './recoveryList';

const r = (id: string, over: Partial<RecoveryListItem> = {}): RecoveryListItem => ({
  id,
  vehicleNumber: id,
  vehicleModel: '',
  summary: '',
  severity: 'LOW',
  status: 'OPEN',
  towRequired: false,
  reportedAt: '2026-10-13T01:00:00Z',
  ...over,
});

describe('sortPool (behaviour preserved)', () => {
  it('mine → unclaimed → taken; urgent first in each band; newest first', () => {
    const list = [
      r('taken', { assigneeName: 'Ken' }),
      r('pool-old', { reportedAt: '2026-10-12T00:00:00Z' }),
      r('pool-new', { reportedAt: '2026-10-13T05:00:00Z' }),
      r('pool-urgent', { urgency: 'URGENT', reportedAt: '2026-10-10T00:00:00Z' }),
      r('mine', { mine: true, assigneeName: 'Me' }),
    ];
    expect(sortPool(list).map((x) => x.id)).toEqual(['mine', 'pool-urgent', 'pool-new', 'pool-old', 'taken']);
  });

  it('does not mutate its input', () => {
    const list = [r('b', { assigneeName: 'K' }), r('a')];
    sortPool(list);
    expect(list.map((x) => x.id)).toEqual(['b', 'a']);
  });
});

describe('poolBand / groupPool', () => {
  it('bands: mine 0, unclaimed 1, taken 2', () => {
    expect(poolBand(r('a', { mine: true, assigneeName: 'Me' }))).toBe(0);
    expect(poolBand(r('a'))).toBe(1);
    expect(poolBand(r('a', { assigneeName: 'Ken' }))).toBe(2);
  });

  it('groups a sorted pool into non-empty Yours / Open pool / Taken, keeping order', () => {
    const sorted = sortPool([r('t', { assigneeName: 'Ken' }), r('p1'), r('p2', { urgency: 'URGENT' })]);
    const groups = groupPool(sorted);
    expect(groups.map((g) => g.title)).toEqual(['Open pool', 'Taken by others']);
    expect(groups[0].items.map((x) => x.id)).toEqual(['p2', 'p1']);
  });
});

describe('recoveryTapAction (behaviour preserved)', () => {
  it('completed tab and accidents open directly', () => {
    expect(recoveryTapAction(r('a'), 'completed', true)).toBe('open');
    expect(recoveryTapAction(r('a', { incidentType: 'ACCIDENT' }), 'active', true)).toBe('open');
  });

  it('rostered SRTs decide; holders get the member sheet; others review', () => {
    expect(recoveryTapAction(r('a'), 'active', true)).toBe('decide');
    expect(recoveryTapAction(r('a', { mine: true }), 'active', false)).toBe('member');
    expect(recoveryTapAction(r('a'), 'active', false)).toBe('review');
    expect(recoveryTapAction(r('a', { incidentType: null }), 'active', false)).toBe('review');
  });
});

describe('lead sheet copy (behaviour preserved)', () => {
  it('toasts per action, pending replacement as fallback at the call site', () => {
    expect(LEAD_ACTION_TOAST.CANCEL).toBe('Job cancelled');
    expect(LEAD_ACTION_TOAST.PEND).toBe('Job pended');
    expect(LEAD_ACTION_TOAST.RETURN_POOL).toBe('Job returned to the pool');
    expect(LEAD_ACTION_TOAST.PEND_REPLACEMENT).toBeUndefined();
  });

  it('subtitle', () => {
    expect(leadSheetSubtitle(true)).toBe('No. 1 SRT — decide what happens with this job');
    expect(leadSheetSubtitle(false)).toBe('Decide what happens with this job');
  });

  it('error copy does not claim there is nothing to do', () => {
    expect(RECOVERY_COPY.error.description).toMatch(/does not mean there are none/);
  });
});
