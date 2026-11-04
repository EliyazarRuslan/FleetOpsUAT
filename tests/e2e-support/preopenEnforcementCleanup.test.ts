// The pre-open E2E flips the shared dev/UAT `preopen.enforcement`; after an
// interrupted run, e2e/db/preopenCleanup.ts puts it back only when the run
// itself was the last writer (never over a later change made in Settings).
import { describe, expect, it } from 'vitest';
import { enforcementCleanup, type PreopenE2EState } from '../../e2e/preopen.state';

const staff = (id: number) => ({ id, email: `e2e-poc-r1-${id}@e2e.invalid`, fullName: 'E2E', roles: [], token: 't' });
const state = (prior: PreopenE2EState['priorEnforcement']): PreopenE2EState => ({
  run: 'r1', serverPid: null, serverLog: '',
  ccr: { id: 'mu-e2e', name: 'E2E', token: 't' } as unknown as PreopenE2EState['ccr'],
  cce: staff(101), qcLead: staff(102), manager: staff(103),
  plates: { test: 'E2E0001A', warn: 'E2E0002B', block: 'E2E0003C', lapse: 'E2E0004D' },
  priorEnforcement: prior,
});
const PRIOR = { value: 'warn', updatedBy: 7, updatedAt: '2026-11-01T09:00:00' };

describe('enforcementCleanup', () => {
  it('restores the prior value when the run (block step) was the last writer', () => {
    expect(enforcementCleanup(state(PRIOR), { value: 'block', updatedBy: 103, updatedAt: null }))
      .toEqual({ kind: 'restore', prior: PRIOR });
  });

  it('restores "no row" when the run created the setting', () => {
    expect(enforcementCleanup(state(null), { value: 'block', updatedBy: 103, updatedAt: null }))
      .toEqual({ kind: 'restore', prior: null });
  });

  it('leaves a value someone changed after the run', () => {
    expect(enforcementCleanup(state(PRIOR), { value: 'block', updatedBy: 7, updatedAt: null }))
      .toMatchObject({ kind: 'leave' });
  });

  it('leaves it when there is no state file or no setting row', () => {
    expect(enforcementCleanup(null, { value: 'block', updatedBy: 103, updatedAt: null })).toMatchObject({ kind: 'leave' });
    expect(enforcementCleanup(state(PRIOR), null)).toMatchObject({ kind: 'leave' });
  });
});
