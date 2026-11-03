import { describe, expect, it } from 'vitest';
import { caseColumnLayout, filterCases, incidentTone, matchesSearch, splitCases, urgencyLabel, urgencyTone } from './caseView';
import type { BreakdownCase } from './types';

function makeCase(over: Partial<BreakdownCase> = {}): BreakdownCase {
  return {
    id: 'c1', vehicleId: 'v1', status: 'OPEN', severity: 'MEDIUM', urgency: 'NON_URGENT', summary: 'Flat battery',
    location: null, towRequired: false, workshopName: null, recoveryTeam: null, towVendor: null, onsiteVendor: null,
    recoveryStatus: null, appointmentAt: null, customerName: 'Acme Pte Ltd', customerPhone: null, incidentType: 'BREAKDOWN',
    claimType: null, assignedTo: null, assignedCce: null, reportedAt: '2026-10-09T08:00:00Z', resolvedAt: null,
    minutesSinceReport: 30, vehicle: { vehicleNumber: 'SBA1234X', model: 'Hiace', cceOwner: null },
    reportedByUser: { fullName: 'Jane Tan' }, assignedToUser: null, holderName: null,
    ...over,
  };
}

describe('badge tones', () => {
  it('maps urgency and severity to semantic tones', () => {
    expect(urgencyTone('URGENT', 'LOW')).toBe('danger');
    expect(urgencyTone('NON_URGENT', 'CRITICAL')).toBe('danger');
    expect(urgencyTone('NON_URGENT', 'HIGH')).toBe('warning');
    expect(urgencyTone(null, 'LOW')).toBe('neutral');
    expect(urgencyLabel('NON_URGENT', 'LOW')).toBe('Non urgent');
    expect(urgencyLabel(null, 'HIGH')).toBe('High');
    expect(incidentTone('ACCIDENT')).toBe('warning');
    expect(incidentTone(null)).toBe('neutral');
  });
});

describe('filtering', () => {
  const a = makeCase();
  const b = makeCase({ id: 'c2', vehicle: { vehicleNumber: 'SKX9Z', model: '', cceOwner: null }, customerName: null, reportedByUser: null, holderName: 'Ali Rahman' });

  it('searches plate, customer, reporter and SRT case-insensitively', () => {
    expect(matchesSearch(a, 'sba12')).toBe(true);
    expect(matchesSearch(a, 'acme')).toBe(true);
    expect(matchesSearch(a, 'jane')).toBe(true);
    expect(matchesSearch(b, 'rahman')).toBe(true);
    expect(matchesSearch(b, 'acme')).toBe(false);
    expect(matchesSearch(b, '  ')).toBe(true);
  });

  it('combines search with the status filter', () => {
    const c = makeCase({ id: 'c3', status: 'CANCELLED', recoveryStatus: 'CANCELLED' });
    expect(filterCases([a, b, c], '', 'UNCLAIMED')).toEqual([a]);
    expect(filterCases([a, b, c], '', 'DISPATCHED')).toEqual([b]);
    expect(filterCases([a, b, c], '', 'CANCELLED')).toEqual([c]);
    expect(filterCases([a, b], 'sba', '')).toEqual([a]);
  });
});

describe('splitCases', () => {
  const sourceJob = (status: string) => ({ status }) as BreakdownCase['sourceJob'];

  it('keeps a case open whatever its planner job status', () => {
    const open = makeCase({ id: 'open' });
    const jobDone = makeCase({ id: 'done', holderName: 'Ali', sourceJob: sourceJob('COMPLETED') });
    const jobCancelled = makeCase({ id: 'cancelled', sourceJob: sourceJob('CANCELLED') });
    const result = splitCases([open, jobDone, jobCancelled]);
    expect(result.open.map((c) => c.id).sort()).toEqual(['cancelled', 'done', 'open']);
    expect(result.closed).toEqual([]);
  });

  it('lists cancelled and resolved cases as closed, newest first', () => {
    const older = makeCase({ id: 'old', status: 'RESOLVED', resolvedAt: '2026-10-01T00:00:00Z' });
    const newer = makeCase({ id: 'new', status: 'CANCELLED', reportedAt: '2026-10-05T00:00:00Z' });
    expect(splitCases([older, newer]).closed.map((c) => c.id)).toEqual(['new', 'old']);
  });

  it('keeps unclaimed cases ahead of held ones', () => {
    const held = makeCase({ id: 'held', holderName: 'Ali', minutesSinceReport: 90 });
    const pool = makeCase({ id: 'pool', minutesSinceReport: 10 });
    expect(splitCases([held, pool]).open.map((c) => c.id)).toEqual(['pool', 'held']);
  });
});

describe('caseColumnLayout', () => {
  const keys = (rows: BreakdownCase[]) => caseColumnLayout(rows).columns.map((c) => c.key);

  it('hides uniform Category and Urgency and names them once', () => {
    const layout = caseColumnLayout([makeCase(), makeCase({ id: 'c2' })]);
    expect(layout.showCategory).toBe(false);
    expect(layout.showUrgency).toBe(false);
    expect(layout.uniformNote).toBe('Breakdown · Non urgent');
  });

  it('shows them again when values differ', () => {
    const rows = [makeCase(), makeCase({ id: 'c2', urgency: 'URGENT', towRequired: true })];
    expect(keys(rows)).toEqual(expect.arrayContaining(['category', 'urgency']));
    expect(caseColumnLayout(rows).uniformNote).toBe('');
  });

  it('hides all-empty Workshop and CCE but keeps every column for a single row', () => {
    expect(keys([makeCase(), makeCase({ id: 'c2' })])).not.toContain('workshop');
    expect(keys([makeCase()])).toContain('category');
  });
});
