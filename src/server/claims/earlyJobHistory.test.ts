import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ recordJobAction: vi.fn(async () => {}) }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

import { logEarlyJobHistory } from './earlyJobHistory';

describe('logEarlyJobHistory', () => {
  it('writes the EARLY_JOB_* line for each state change', () => {
    logEarlyJobHistory({ jobId: 'job-1', log: 'ON_TIME', detail: 'Departed 08:12', actorEmail: 'a@x.com', actorName: 'Ahmad' });
    logEarlyJobHistory({ jobId: 'job-1', log: 'LATE', detail: null, actorEmail: null, actorName: null });
    expect(m.recordJobAction).toHaveBeenNthCalledWith(1, {
      jobId: 'job-1', action: 'EARLY_JOB_DEPARTED', reason: 'Departed before 08:30 — Early Job $25 kept',
      detail: 'Departed 08:12', actorEmail: 'a@x.com', actorName: 'Ahmad',
    });
    expect(m.recordJobAction).toHaveBeenNthCalledWith(2, expect.objectContaining({ action: 'EARLY_JOB_LATE', reason: 'Early Job $25 held — late' }));
  });
});
