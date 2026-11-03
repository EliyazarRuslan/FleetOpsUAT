import { describe, expect, it } from 'vitest';
import { completedJobHistory } from './completedJobHistory';
import type { DetailData } from './completedJobDetail.types';

const base = (over: Partial<DetailData>): DetailData =>
  ({
    source: 'DETAILING',
    completedAt: '2026-10-05T06:00:00.000Z',
    completedBy: 'Ali',
    runnerName: 'Ben',
    job: { pickUpBy: 'Chen' },
    submission: null,
    events: [],
    ...over,
  }) as DetailData;

describe('completedJobHistory', () => {
  it('adds the completion as an event when no runner event records it', () => {
    const events = completedJobHistory(
      base({ events: [{ type: 'VIEWED', status: null, remarks: null, runnerName: 'Ben', createdAt: '2026-10-05T05:00:00.000Z' }] }),
    );
    expect(events.map((e) => e.title)).toEqual(['Job completed', 'Link opened']);
    expect(events[0]).toMatchObject({ at: '2026-10-05T06:00:00.000Z', actor: 'Ali', tone: 'success' });
  });

  it('falls back to the runner, then the job CCR/SRT, for who completed it', () => {
    expect(completedJobHistory(base({ completedBy: null }))[0].actor).toBe('Ben');
    expect(completedJobHistory(base({ completedBy: null, runnerName: null }))[0].actor).toBe('Chen');
  });

  it('does not duplicate a completion the runner events already carry', () => {
    const events = completedJobHistory(
      base({ events: [{ type: 'MOBILE_COMPLETED', status: null, remarks: null, runnerName: 'Ben', createdAt: '2026-10-05T06:00:00.000Z' }] }),
    );
    expect(events.filter((e) => e.title === 'Job completed')).toHaveLength(1);
  });

  it('treats a status change to COMPLETED as the completion', () => {
    const events = completedJobHistory(
      base({ events: [{ type: 'STATUS_CHANGE', status: 'COMPLETED', remarks: null, runnerName: 'Ben', createdAt: '2026-10-05T06:00:00.000Z' }] }),
    );
    expect(events).toHaveLength(1);
  });

  it('adds nothing without a completion time', () => {
    expect(completedJobHistory(base({ completedAt: null }))).toEqual([]);
  });
});
