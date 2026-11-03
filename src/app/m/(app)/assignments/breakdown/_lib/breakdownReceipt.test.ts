import { describe, expect, it } from 'vitest';
import { breakdownReceipt } from './breakdownReceipt';

const tally = { urls: ['/u/1'], queued: 2, rejected: [] };

describe('breakdownReceipt', () => {
  it('a queued report is saved on the phone; photos are matched on the shared client report id', () => {
    const r = breakdownReceipt({ data: { id: 'rep-1', status: 'QUEUED_OFFLINE', photoTally: tally }, clientReportId: 'rep-1', jobRef: 'BD1', plate: 'sgp1a', picked: 3, submittedAt: 1 });
    expect(r.work).toBe('saved-on-phone');
    expect(r.evidence).toEqual({ received: 1, onPhone: 2, needsRetry: 0, lost: 0 });
    expect(r.evidenceMatch).toEqual([{ field: 'clientReportId', value: 'rep-1' }]);
    expect(r.plate).toBe('SGP1A');
  });

  it('a sent report is submitted; photos also match the server report id', () => {
    const r = breakdownReceipt({ data: { id: 'srv-9', status: 'OPEN', photoTally: tally }, clientReportId: 'rep-1', jobRef: null, plate: '', picked: 3, submittedAt: 1 });
    expect(r.work).toBe('submitted');
    expect(r.evidenceMatch).toContainEqual({ field: 'reportId', value: 'srv-9' });
    expect(r.job).toBeNull();
  });
});
