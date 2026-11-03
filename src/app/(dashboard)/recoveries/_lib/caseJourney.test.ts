import { describe, expect, it } from 'vitest';
import { recoveryCaseEvents, sourceJobEditValues } from './caseJourney';
import type { BreakdownCase } from './types';

const base = {
  id: 'c1',
  reportedAt: '2026-10-01T01:00:00Z',
  resolvedAt: null,
  summary: 'Flat tyre',
  reportedByUser: { fullName: 'Ann' },
  mobileReport: null,
  sourceJob: null,
} as unknown as BreakdownCase;

describe('recoveryCaseEvents', () => {
  it('starts with the report, by its reporter', () => {
    expect(recoveryCaseEvents(base)).toEqual([
      expect.objectContaining({ title: 'Case reported', detail: 'Flat tyre', actor: 'Ann', at: '2026-10-01T01:00:00Z' }),
    ]);
  });

  it('adds the mobile report and the resolution', () => {
    const c = {
      ...base,
      resolvedAt: '2026-10-01T05:00:00Z',
      mobileReport: { jobType: 'Breakdown', submittedAt: '2026-10-01T03:00:00Z', callerName: 'Bo' },
    } as unknown as BreakdownCase;
    expect(recoveryCaseEvents(c).map((e) => [e.title, e.tone])).toEqual([
      ['Case reported', 'neutral'],
      ['Mobile report submitted', 'info'],
      ['Case closed', 'success'],
    ]);
  });
});

describe('sourceJobEditValues', () => {
  it('maps source-job fields to their detailing field keys, blank for null', () => {
    const c = { ...base, sourceJob: { id: 'j1', jobPic: 'Cai', customerName: null, contactNumber: '9', company: 'Acme', address: null, remarks: 'r' } } as unknown as BreakdownCase;
    expect(sourceJobEditValues(c)).toEqual({ jobPic: 'Cai', username: '', contactNumber: '9', company: 'Acme', address: '', remarks: 'r' });
  });

  it('is empty without a source job', () => {
    expect(sourceJobEditValues(base)).toEqual({});
  });
});
