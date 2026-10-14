import { describe, it, expect } from 'vitest';
import {
  cutoffLabel,
  departOutcome,
  departWindowOpen,
  isTaggableJobTime,
  minutesFromCutoff,
  parseJobTimeMinutes,
  resolveDepartInstant,
} from './earlyJobTime';

/** A Singapore wall-clock instant. */
const sg = (hhmm: string, day = '2026-10-14') => new Date(`${day}T${hhmm}:00+08:00`);

describe('parseJobTimeMinutes', () => {
  it('reads the picker value and legacy free text', () => {
    expect(parseJobTimeMinutes('09:15')).toBe(555);
    expect(parseJobTimeMinutes('0930hrs')).toBe(570);
    expect(parseJobTimeMinutes('9.30am')).toBe(570);
    expect(parseJobTimeMinutes('1:30pm')).toBe(810);
    expect(parseJobTimeMinutes('0930hrs - 1000hrs')).toBe(570);
    expect(parseJobTimeMinutes('830am')).toBe(510);
    expect(parseJobTimeMinutes('930hrs')).toBe(570);
    expect(parseJobTimeMinutes('1:30')).toBe(90);
  });

  it('ignores seconds', () => {
    expect(parseJobTimeMinutes('09:15:59')).toBe(555);
  });

  it('reads the start of a range', () => {
    expect(parseJobTimeMinutes('0930-1000')).toBe(570);
    expect(parseJobTimeMinutes('0930hrs - 1000hrs')).toBe(570);
    expect(parseJobTimeMinutes('8.30-9am')).toBe(510);
    expect(parseJobTimeMinutes('8:30 – 9:30am')).toBe(510);
  });

  it('treats trailing text like 3 pax as unparseable', () => {
    expect(parseJobTimeMinutes('3 pax')).toBeNull();
  });

  it('is null for blank or nonsense', () => {
    expect(parseJobTimeMinutes(null)).toBeNull();
    expect(parseJobTimeMinutes('')).toBeNull();
    expect(parseJobTimeMinutes('TBC')).toBeNull();
    expect(parseJobTimeMinutes('25:00')).toBeNull();
  });
});

describe('isTaggableJobTime (D2/D3, Q2)', () => {
  it('allows Job Time up to and including 09:15', () => {
    expect(isTaggableJobTime('07:30')).toBe(true);
    expect(isTaggableJobTime('09:15')).toBe(true);
    expect(isTaggableJobTime('09:16')).toBe(false);
    expect(isTaggableJobTime('09:30')).toBe(false);
    expect(isTaggableJobTime('830am')).toBe(true);
    expect(isTaggableJobTime('930hrs')).toBe(false);
  });

  it('needs Job Time of 06:00 or later (01:30, 02:00, 03:00 are placeholders)', () => {
    for (const t of ['01:30', '02:00', '03:00', '05:59']) expect(isTaggableJobTime(t)).toBe(false);
    expect(isTaggableJobTime('06:00')).toBe(true);
    expect(isTaggableJobTime('2-3pm')).toBe(false);
    expect(isTaggableJobTime('2–3pm')).toBe(false);
    expect(isTaggableJobTime('09:15:59')).toBe(true);
    expect(isTaggableJobTime('0930-1000')).toBe(false);
    expect(isTaggableJobTime('8.30-9am')).toBe(true);
  });

  it('never tags a blank Job Time', () => {
    expect(isTaggableJobTime(null)).toBe(false);
    expect(isTaggableJobTime('  ')).toBe(false);
  });
});

describe('departWindowOpen (D4)', () => {
  it('opens at 07:00 SGT on the job day', () => {
    expect(departWindowOpen(sg('06:59'), '2026-10-14')).toBe(false);
    expect(departWindowOpen(sg('07:00'), '2026-10-14')).toBe(true);
  });

  it('is closed before the job day and open after it', () => {
    expect(departWindowOpen(sg('08:00', '2026-10-13'), '2026-10-14')).toBe(false);
    expect(departWindowOpen(sg('06:00', '2026-10-15'), '2026-10-14')).toBe(true);
  });
});

describe('departOutcome (D5/D6)', () => {
  it('is ON_TIME strictly before 08:30 on the job day', () => {
    expect(departOutcome(sg('08:29'), '2026-10-14')).toBe('ON_TIME');
    expect(departOutcome(sg('08:30'), '2026-10-14')).toBe('LATE');
    expect(departOutcome(new Date('2026-10-14T08:29:59+08:00'), '2026-10-14')).toBe('ON_TIME');
    expect(departOutcome(new Date('2026-10-14T08:30:00+08:00'), '2026-10-14')).toBe('LATE');
  });

  it('is LATE on any later day', () => {
    expect(departOutcome(sg('07:10', '2026-10-15'), '2026-10-14')).toBe('LATE');
  });
});

describe('minutesFromCutoff / cutoffLabel', () => {
  it('counts the minutes either side of 08:30', () => {
    expect(minutesFromCutoff(sg('08:18').toISOString())).toBe(-12);
    expect(minutesFromCutoff(sg('08:47').toISOString())).toBe(17);
    expect(minutesFromCutoff(null)).toBeNull();
  });

  it('reads like the Command Center row', () => {
    expect(cutoffLabel(sg('08:18').toISOString())).toBe('12 min before 08:30');
    expect(cutoffLabel(sg('08:47').toISOString())).toBe('17 min late');
    expect(cutoffLabel(sg('08:30').toISOString())).toBe('at 08:30 — late');
    expect(cutoffLabel(null)).toBeNull();
  });
});

describe('resolveDepartInstant (R2: the server clock decides)', () => {
  const now = sg('09:05');

  it('settles at the server clock for a live tap, with no reported time', () => {
    expect(resolveDepartInstant(now, null)).toEqual({ at: now, reportedAt: null });
    const nearNow = new Date(now.getTime() - 60_000);
    expect(resolveDepartInstant(now, nearNow.toISOString())).toEqual({ at: now, reportedAt: null });
  });

  it('never lets a queued tap time settle the Depart, but reports it', () => {
    const tapped = sg('08:20');
    const r = resolveDepartInstant(now, tapped.toISOString());
    expect(r.at).toEqual(now);
    expect(r.reportedAt).toEqual(tapped);
    expect(departOutcome(r.at, '2026-10-14')).toBe('LATE');
  });

  it('drops a tap time from the future, older than 12 h, or unparsable', () => {
    expect(resolveDepartInstant(now, sg('09:30').toISOString())).toEqual({ at: now, reportedAt: null });
    expect(resolveDepartInstant(now, sg('08:00', '2026-10-13').toISOString())).toEqual({ at: now, reportedAt: null });
    expect(resolveDepartInstant(now, 'yesterday')).toEqual({ at: now, reportedAt: null });
  });

  it('trusts the reported time up to exactly 12 h old, not beyond', () => {
    const edge = new Date(now.getTime() - 12 * 3600_000);
    expect(resolveDepartInstant(now, edge.toISOString()).reportedAt).toEqual(edge);
    const over = new Date(now.getTime() - 12 * 3600_000 - 1);
    expect(resolveDepartInstant(now, over.toISOString()).reportedAt).toBeNull();
  });
});
