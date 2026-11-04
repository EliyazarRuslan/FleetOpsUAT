import { describe, expect, it } from 'vitest';
import {
  classifyPreopen, isPreopenClear, parsePreopenConflict, preopenHeadline, preopenOverrideSchema,
  PREOPEN_KINDS, type PreopenLatest, type PreopenState,
} from './guard';

const latest = (over: Partial<PreopenLatest> = {}): PreopenLatest => ({
  id: 'chk-1',
  refNo: 'POC-2026-00012',
  status: 'QC_PASSED',
  consumedAt: null,
  lapsedAt: null,
  consumedRef: null,
  usedSincePass: false,
  ...over,
});

describe('classifyPreopen — the latest check for the plate', () => {
  it('no row → MISSING', () => {
    expect(classifyPreopen('SBA1234A', null)).toEqual({
      plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null,
    });
  });

  it('QC_PASSED, unconsumed, not lapsed, unused → VALID', () => {
    expect(classifyPreopen('SBA1234A', latest())).toEqual({
      plate: 'SBA1234A', kind: 'VALID', checkId: 'chk-1', ref: 'POC-2026-00012', status: 'QC_PASSED',
    });
  });

  it('QC_PASSED but a handover or return was seen since the pass → USED (defence in depth)', () => {
    expect(classifyPreopen('SBA1234A', latest({ usedSincePass: true })).kind).toBe('USED');
  });

  it('QC_PASSED with consumed_at or lapsed_at set is never VALID', () => {
    expect(classifyPreopen('P', latest({ consumedAt: '2026-11-04T10:00:00' })).kind).not.toBe('VALID');
    expect(classifyPreopen('P', latest({ lapsedAt: new Date() })).kind).not.toBe('VALID');
  });

  it('CONSUMED by the same job handover → SAME_HANDOVER', () => {
    const row = latest({ status: 'CONSUMED', consumedAt: new Date(), consumedRef: 'job:abc' });
    expect(classifyPreopen('P', row, 'job:abc').kind).toBe('SAME_HANDOVER');
  });

  it('CONSUMED by the same job, but the plate came back since → USED (owner decision Q1)', () => {
    const row = latest({ status: 'CONSUMED', consumedAt: new Date(), consumedRef: 'job:abc', returnedSinceConsume: true });
    expect(classifyPreopen('P', row, 'job:abc').kind).toBe('USED');
  });

  it('CONSUMED by another ref, or with no handover ref → USED', () => {
    const row = latest({ status: 'CONSUMED', consumedAt: new Date(), consumedRef: 'job:abc' });
    expect(classifyPreopen('P', row, 'job:other').kind).toBe('USED');
    expect(classifyPreopen('P', row).kind).toBe('USED');
    expect(classifyPreopen('P', row, null).kind).toBe('USED');
  });

  it('a null consumed_ref never matches a null handover ref', () => {
    const row = latest({ status: 'CONSUMED', consumedAt: new Date(), consumedRef: null });
    expect(classifyPreopen('P', row, null).kind).toBe('USED');
    expect(classifyPreopen('P', row, '').kind).toBe('USED');
  });

  it('LAPSED → LAPSED', () => {
    expect(classifyPreopen('P', latest({ status: 'LAPSED', lapsedAt: new Date() })).kind).toBe('LAPSED');
  });

  it.each(['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED'] as const)('%s → NOT_PASSED', (status) => {
    expect(classifyPreopen('P', latest({ status })).kind).toBe('NOT_PASSED');
  });

  it('an unknown status from the database → NOT_PASSED, status null', () => {
    const state = classifyPreopen('P', latest({ status: 'BOGUS' as never }));
    expect(state.kind).toBe('NOT_PASSED');
    expect(state.status).toBeNull();
  });

  it('does not mutate the input row', () => {
    const row = Object.freeze(latest());
    expect(() => classifyPreopen('P', row)).not.toThrow();
  });
});

describe('isPreopenClear', () => {
  it.each(PREOPEN_KINDS.map((k) => [k, k === 'VALID' || k === 'SAME_HANDOVER'] as const))('%s → %s', (kind, clear) => {
    expect(isPreopenClear(kind)).toBe(clear);
  });
});

describe('preopenOverrideSchema', () => {
  it('accepts a trimmed reason of 10–500 characters', () => {
    expect(preopenOverrideSchema.parse({ reason: '  Customer waiting, QC tomorrow  ' })).toEqual({
      reason: 'Customer waiting, QC tomorrow',
    });
    expect(preopenOverrideSchema.safeParse({ reason: 'x'.repeat(500) }).success).toBe(true);
  });

  it('rejects a reason under 10 characters after trimming', () => {
    const r = preopenOverrideSchema.safeParse({ reason: '   short    ' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Give a reason of at least 10 characters');
  });

  it('rejects over 500 characters, a missing reason and unknown keys', () => {
    expect(preopenOverrideSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(preopenOverrideSchema.safeParse({}).success).toBe(false);
    expect(preopenOverrideSchema.safeParse({ reason: 'long enough reason', extra: 1 }).success).toBe(false);
  });
});

describe('preopenHeadline', () => {
  const state = (over: Partial<PreopenState>): PreopenState => ({
    plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null, ...over,
  });

  it('missing', () => {
    expect(preopenHeadline(state({}))).toBe('SBA1234A has no pre-open check');
  });

  it('not passed names the ref and the stage', () => {
    expect(preopenHeadline(state({ kind: 'NOT_PASSED', checkId: 'c', ref: 'POC-2026-00012', status: 'IN_PREP' })))
      .toBe('SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed');
    expect(preopenHeadline(state({ kind: 'NOT_PASSED', checkId: 'c', ref: 'POC-2026-00012', status: 'QC_FAILED' })))
      .toBe('SBA1234A pre-open POC-2026-00012 is QC failed — not QC-passed');
  });

  it('not passed without a ref or status still reads', () => {
    expect(preopenHeadline(state({ kind: 'NOT_PASSED' }))).toBe('SBA1234A pre-open is not QC-passed');
  });

  it('used', () => {
    expect(preopenHeadline(state({ kind: 'USED', ref: 'POC-2026-00012', status: 'CONSUMED' })))
      .toBe('SBA1234A pre-open was already used for a handover');
  });

  it('lapsed', () => {
    expect(preopenHeadline(state({ kind: 'LAPSED', ref: 'POC-2026-00012', status: 'LAPSED' })))
      .toBe('SBA1234A pre-open POC-2026-00012 has lapsed — the vehicle came back since QC');
  });

  it('valid and same handover', () => {
    expect(preopenHeadline(state({ kind: 'VALID', ref: 'POC-2026-00012', status: 'QC_PASSED' })))
      .toBe('SBA1234A pre-open POC-2026-00012 is QC-passed');
    expect(preopenHeadline(state({ kind: 'SAME_HANDOVER', ref: 'POC-2026-00012', status: 'CONSUMED' })))
      .toBe('SBA1234A pre-open POC-2026-00012 is QC-passed');
  });
});

describe('parsePreopenConflict', () => {
  const body = {
    success: false,
    error: 'SBA1234A has no pre-open check',
    code: 'PREOPEN_REQUIRED',
    plate: 'SBA1234A',
    checkId: null,
    ref: null,
    status: null,
    kind: 'MISSING',
    canOverride: true,
  };

  it('a 409 PREOPEN_REQUIRED → state, canOverride, message', () => {
    expect(parsePreopenConflict(409, body)).toEqual({
      state: { plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null },
      canOverride: true,
      message: 'SBA1234A has no pre-open check',
    });
  });

  it('carries a check id, ref and status', () => {
    const parsed = parsePreopenConflict(409, {
      ...body, checkId: 'c1', ref: 'POC-2026-00012', status: 'IN_PREP', kind: 'NOT_PASSED', canOverride: false,
    });
    expect(parsed?.state).toEqual({
      plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: 'c1', ref: 'POC-2026-00012', status: 'IN_PREP',
    });
    expect(parsed?.canOverride).toBe(false);
  });

  it('sanitises unknown kinds and statuses, and falls back on the message', () => {
    const parsed = parsePreopenConflict(409, { code: 'PREOPEN_REQUIRED', kind: 'NOPE', status: 'NOPE', canOverride: 'yes' });
    expect(parsed).toEqual({
      state: { plate: '', kind: 'NOT_PASSED', checkId: null, ref: null, status: null },
      canOverride: false,
      message: 'This vehicle has not passed pre-open QC',
    });
  });

  it('null for any other status, code or body', () => {
    expect(parsePreopenConflict(400, body)).toBeNull();
    expect(parsePreopenConflict(409, { ...body, code: 'ACCIDENT_HOLD' })).toBeNull();
    expect(parsePreopenConflict(409, null)).toBeNull();
    expect(parsePreopenConflict(409, 'PREOPEN_REQUIRED')).toBeNull();
  });
});
