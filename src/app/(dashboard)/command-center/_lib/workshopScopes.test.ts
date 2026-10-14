import { describe, it, expect } from 'vitest';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
  visitDotState,
  withPairSeqs,
  type WorkshopScopePair,
} from './workshopScopes';

const pair = (over: Partial<WorkshopScopePair> = {}): WorkshopScopePair => ({
  workshop: 'GBS',
  scope: 'Servicing',
  ...over,
});

describe('withPairSeqs', () => {
  it('numbers legacy pairs (no seq) 1..n by position', () => {
    const out = withPairSeqs([pair(), pair({ scope: 'Polishing' }), pair({ scope: 'Wash' })]);
    expect(out.map((p) => p.seq)).toEqual([1, 2, 3]);
  });

  it('keeps a persisted seq regardless of array position', () => {
    const out = withPairSeqs([pair({ scope: 'Wash', seq: 3 }), pair({ seq: 1 }), pair({ seq: 2 })]);
    expect(out.map((p) => p.seq)).toEqual([3, 1, 2]);
  });

  it('numbers a newly added pair from max(seq) + 1', () => {
    const out = withPairSeqs([pair({ seq: 1 }), pair({ seq: 2 }), pair({ scope: 'Returning of Vehicle' })]);
    expect(out[2].seq).toBe(3);
  });

  // Regression — the Ready-To-Return reset. The RTR click appends the
  // "Returning of Vehicle" leg, then assigning it to a CCR moves that pair to
  // the FRONT of the array (command-center page.tsx onAssigned). Position-based
  // numbering showed the third visit as -01; the persisted seq keeps it at -03.
  it('keeps the RTR return leg at its own visit number after the assign reorder', () => {
    const afterRtr = withPairSeqs([
      pair({ seq: 1, completed: true }),
      pair({ seq: 2, scope: 'Polishing', completed: true }),
      pair({ scope: 'Returning of Vehicle' }),
    ]);
    const [returnLeg] = afterRtr.splice(2, 1);
    const afterDispatch = withPairSeqs([{ ...returnLeg, ccr: 'Runner A' }, ...afterRtr]);

    expect(afterDispatch[0].scope).toBe('Returning of Vehicle');
    expect(afterDispatch[0].seq).toBe(3);
    expect(afterDispatch.map((p) => p.seq)).toEqual([3, 1, 2]);
  });

  it('never hands two pairs the same number when a seq is duplicated', () => {
    const out = withPairSeqs([pair({ seq: 2 }), pair({ seq: 2 }), pair()]);
    expect(new Set(out.map((p) => p.seq)).size).toBe(3);
  });
});

describe('normalizeWorkshopScopes', () => {
  it('preserves seq, returnedAt and returnedBy', () => {
    const raw = JSON.stringify([
      {
        workshop: 'GBS',
        scope: 'Returning of Vehicle',
        seq: 3,
        collectedAt: '2026-07-29T02:00:00.000Z',
        returnedAt: '2026-07-29T03:00:00.000Z',
        returnedBy: 'Runner A',
      },
    ]);
    expect(normalizeWorkshopScopes(raw)[0]).toMatchObject({
      seq: 3,
      returnedAt: '2026-07-29T03:00:00.000Z',
      returnedBy: 'Runner A',
    });
  });

  it('round-trips the replacement-kept stamp (replacementKeptAt / replacementKeptBy)', () => {
    const raw = JSON.stringify([
      { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 3, replacementKeptAt: '2026-10-07T02:00:00.000Z', replacementKeptBy: 'Runner A' },
      { workshop: 'GBS', scope: 'Servicing', seq: 1 },
    ]);
    const pairs = normalizeWorkshopScopes(raw);
    expect(pairs[0]).toMatchObject({ replacementKeptAt: '2026-10-07T02:00:00.000Z', replacementKeptBy: 'Runner A' });
    expect(pairs[1]).not.toHaveProperty('replacementKeptAt');
    expect(pairs[1]).not.toHaveProperty('replacementKeptBy');
    // Array input (the API shape) keeps it too.
    expect(normalizeWorkshopScopes(JSON.parse(raw))[0].replacementKeptBy).toBe('Runner A');
  });

  it('drops a non-positive or non-integer seq', () => {
    const raw = JSON.stringify([
      { workshop: 'GBS', scope: 'A', seq: 0 },
      { workshop: 'GBS', scope: 'B', seq: 1.5 },
      { workshop: 'GBS', scope: 'C', seq: '2' },
    ]);
    const pairs = normalizeWorkshopScopes(raw);
    expect(pairs[0].seq).toBeUndefined();
    expect(pairs[1].seq).toBeUndefined();
    // Numeric strings still resolve — the JSON column round-trips loosely.
    expect(pairs[2].seq).toBe(2);
  });
});

describe('isReturnVehicleScope', () => {
  it('matches the collect-back leg trimmed and case-insensitively', () => {
    expect(isReturnVehicleScope('Returning of Vehicle')).toBe(true);
    expect(isReturnVehicleScope('  returning of vehicle  ')).toBe(true);
    expect(isReturnVehicleScope('RETURNING OF VEHICLE')).toBe(true);
  });

  it('rejects any other scope', () => {
    expect(isReturnVehicleScope('Polish')).toBe(false);
    expect(isReturnVehicleScope('Return of Vehicle')).toBe(false);
    expect(isReturnVehicleScope('')).toBe(false);
    expect(isReturnVehicleScope(null)).toBe(false);
    expect(isReturnVehicleScope(undefined)).toBe(false);
  });
});

describe('visitDotState', () => {
  it('reads both dots off the pair stamps', () => {
    expect(visitDotState(pair())).toEqual({ started: false, completed: false });
    expect(visitDotState(pair({ startedAt: '2026-07-29T01:00:00.000Z' })))
      .toEqual({ started: true, completed: false });
    expect(visitDotState(pair({ startedAt: '2026-07-29T01:00:00.000Z', completed: true })))
      .toEqual({ started: true, completed: true });
  });

  it('treats a blank startedAt as not started', () => {
    expect(visitDotState(pair({ startedAt: '   ' })).started).toBe(false);
  });

  it('can show completed without a start stamp (mobile completed offline)', () => {
    expect(visitDotState(pair({ completed: true }))).toEqual({ started: false, completed: true });
  });
});

describe('normalizeWorkshopScopes — failure identity', () => {
  it('keeps the failed CCR email and visit start through a round-trip', () => {
    const [pair] = normalizeWorkshopScopes(JSON.stringify([{
      workshop: 'W', scope: 'S', unsuccessful: true,
      failures: [{ ccr: 'Ravi', ccrEmail: 'ravi@goldbellcorp.com', at: '2026-09-29T00:30:00.000Z', startedAt: '2026-09-29T00:05:00.000Z' }],
    }]));
    expect(pair.failures?.[0]).toMatchObject({ ccrEmail: 'ravi@goldbellcorp.com', startedAt: '2026-09-29T00:05:00.000Z' });
  });
});

describe('normalizeWorkshopScopes — Depart stamp (Early Job)', () => {
  it('keeps departedAt / departedBy / departReportedAt through a read-modify-write', () => {
    const raw = JSON.stringify([{
      workshop: 'GBS', scope: 'Servicing', seq: 1, ccr: 'Ahmad',
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad Rizal',
      departReportedAt: '2026-10-14T00:05:00.000Z',
    }]);
    expect(normalizeWorkshopScopes(raw)[0]).toMatchObject({
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad Rizal',
      departReportedAt: '2026-10-14T00:05:00.000Z',
    });
  });
});
