import { describe, expect, it } from 'vitest';
import { fromAuditHistory, fromJourney, fromRunnerEvents, mergeHistory, pageHistory } from './historyEvents';

describe('fromJourney', () => {
  it('maps journey events and tones them by kind', () => {
    const [created, done] = fromJourney([
      { at: '2026-10-01T01:00:00Z', kind: 'CREATED', label: 'Job created by Ann' },
      { at: '2026-10-02T01:00:00Z', kind: 'COMPLETED', label: 'Completed', detail: 'by Ben' },
    ]);
    expect(created).toMatchObject({ title: 'Job created by Ann', tone: 'neutral' });
    expect(done).toMatchObject({ title: 'Completed', detail: 'by Ben', tone: 'success' });
    expect(created.id).not.toBe(done.id);
  });
});

describe('fromRunnerEvents', () => {
  it('labels runner events through the caller and keeps remarks + runner', () => {
    const [ev] = fromRunnerEvents(
      [{ type: 'MOBILE_COMPLETED', status: null, remarks: 'All good', runnerName: 'Cai', createdAt: '2026-10-01T00:00:00Z' }],
      () => 'Job completed',
    );
    expect(ev).toMatchObject({ title: 'Job completed', detail: 'All good', actor: 'Cai', tone: 'success' });
  });
});

describe('fromAuditHistory', () => {
  it('keeps actor and detail', () => {
    const [ev] = fromAuditHistory([{ at: '2026-10-01T00:00:00Z', kind: 'MARKED_FAILED', label: 'Marked FAILED', detail: 'No show', actor: 'Dee' }]);
    expect(ev).toMatchObject({ title: 'Marked FAILED', detail: 'No show', actor: 'Dee', tone: 'danger' });
  });

  it('prefers the resolved display name over the stored actor', () => {
    const [ev] = fromAuditHistory([{ at: '2026-10-01T00:00:00Z', kind: 'STATUS', label: 'Status → CANCELLED', detail: null, actor: 'dee@x.com', actorName: 'Dee Tan' }]);
    expect(ev.actor).toBe('Dee Tan');
  });

  it('gives same-second repeated rows distinct ids', () => {
    const row = { at: '2026-10-01T00:00:00Z', kind: 'UPDATE', label: 'Updated remarks', detail: null, actor: 'Dee' };
    const ids = fromAuditHistory([row, row]).map((e) => e.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('mergeHistory', () => {
  it('sorts newest first, undated last, and drops duplicates', () => {
    const a = fromJourney([
      { at: '2026-10-01T00:00:00Z', kind: 'CREATED', label: 'Created' },
      { at: null, kind: 'NOTE', label: 'Undated' },
    ]);
    const b = fromJourney([
      { at: '2026-10-03T00:00:00Z', kind: 'COMPLETED', label: 'Done' },
      { at: '2026-10-01T00:00:00Z', kind: 'CREATED', label: 'Created' },
    ]);
    expect(mergeHistory(a, b).map((e) => e.title)).toEqual(['Done', 'Created', 'Undated']);
  });
});

describe('pageHistory', () => {
  it('slices a page and clamps past the end', () => {
    const events = fromJourney(
      ['1', '2', '3', '4', '5', '6', '7'].map((d) => ({ at: `2026-10-0${d}T00:00:00Z`, kind: 'NOTE', label: d })),
    );
    expect(pageHistory(events, 0, 5)).toMatchObject({ page: 0, pageCount: 2, start: 0 });
    expect(pageHistory(events, 9, 5)).toMatchObject({ page: 1, start: 5 });
    expect(pageHistory(events, 9, 5).visible).toHaveLength(2);
    expect(pageHistory([], 3, 5)).toMatchObject({ page: 0, pageCount: 0, visible: [] });
  });
});

describe('Early Job history tones', () => {
  it('tones each Early Job line', () => {
    const tones = ['EARLY_JOB_TAGGED', 'EARLY_JOB_UNTAGGED', 'EARLY_JOB_DEPARTED', 'EARLY_JOB_LATE', 'EARLY_JOB_RESTORED']
      .map((kind) => fromAuditHistory([{ at: '2026-10-14T00:00:00Z', kind, label: kind, detail: null, actor: null }])[0].tone);
    expect(tones).toEqual(['info', 'neutral', 'success', 'warning', 'success']);
  });
});
