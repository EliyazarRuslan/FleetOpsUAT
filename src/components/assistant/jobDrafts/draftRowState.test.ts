import { describe, expect, it } from 'vitest';
import { readStoredDrafts, readStoredDraftState } from './draftRowState';

describe('readStoredDrafts', () => {
  it('fills missing arrays and fields so an old or damaged row cannot crash the card', () => {
    const out = readStoredDrafts({ rows: [{ key: 'r0', vehicleNumber: 'SNR995T', status: 'ready' }] });
    expect(out?.rows[0]).toMatchObject({ key: 'r0', vehicleNumber: 'SNR995T', status: 'ready', missing: [], notes: [], remarks: '', earlyJob: false });
  });

  it('treats an unknown status as blocked (never creatable) and keeps only string list items', () => {
    const out = readStoredDrafts({ rows: [{ key: 'r0', vehicleNumber: 'X', status: 'go', missing: ['Date', 3], notes: 'oops' }] });
    expect(out?.rows[0]).toMatchObject({ status: 'blocked', missing: ['Date'], notes: [] });
  });

  it('drops rows without a key or plate, and empty results', () => {
    expect(readStoredDrafts({ rows: [{ vehicleNumber: 'X' }, null, 'r'] })).toBeUndefined();
    expect(readStoredDrafts('nope')).toBeUndefined();
  });
});

describe('readStoredDraftState', () => {
  it('keeps the saved plate and date of a row created through Edit', () => {
    expect(readStoredDraftState({ r0: { phase: 'created', lane: '1330', movedToWaitlist: false, vehicleNumber: 'SKP9999Z', date: '2026-12-11' } })).toEqual({
      r0: { phase: 'created', lane: '1330', movedToWaitlist: false, vehicleNumber: 'SKP9999Z', date: '2026-12-11' },
    });
  });
});
