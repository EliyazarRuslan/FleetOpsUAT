import { describe, expect, it } from 'vitest';
import { closedCasesHeading } from './closedCases';

type Row = Parameters<typeof closedCasesHeading>[0][number];
const row = (status: string, recoveryStatus: string | null = null): Row => ({ status, recoveryStatus, holderName: null, sourceJob: null });

describe('closedCasesHeading', () => {
  it('counts every closed case and splits resolved from cancelled', () => {
    const rows = [...Array.from({ length: 30 }, () => row('RESOLVED')), row('CANCELLED'), row('RESOLVED', 'CANCELLED'), row('CANCELLED')];
    expect(closedCasesHeading(rows, null)).toEqual({ title: '33 closed cases', note: '30 resolved · 3 cancelled' });
  });

  it('uses the singular and drops a zero part', () => {
    expect(closedCasesHeading([row('RESOLVED')], null)).toEqual({ title: '1 closed case', note: '1 resolved' });
  });

  it('says so when the server returned only the latest closed cases', () => {
    const heading = closedCasesHeading([row('RESOLVED')], { closedTotal: 250, closedReturned: 200 });
    expect(heading.note).toBe('1 resolved · latest 200 of 250 loaded');
  });
});
