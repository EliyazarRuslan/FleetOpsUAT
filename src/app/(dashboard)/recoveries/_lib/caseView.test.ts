import { describe, expect, it } from 'vitest';
import { caseColumnLayout, filterOpenCases, incidentTone, matchesSearch, srtStage, urgencyLabel, urgencyTone } from './caseView';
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

describe('srtStage', () => {
  it('reads the pool stage from the holder and lifecycle', () => {
    expect(srtStage({ holderName: null, recoveryStatus: 'ONSITE' })).toBe('UNCLAIMED');
    expect(srtStage({ holderName: ' ', recoveryStatus: null })).toBe('UNCLAIMED');
    expect(srtStage({ holderName: 'Ali', recoveryStatus: null })).toBe('DISPATCHED');
    expect(srtStage({ holderName: 'Ali', recoveryStatus: 'onsite' })).toBe('ONSITE');
    expect(srtStage({ holderName: 'Ali', recoveryStatus: 'RECOVERED' })).toBe('RECOVERED');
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

  it('combines search with the stage filter', () => {
    expect(filterOpenCases([a, b], '', 'UNCLAIMED')).toEqual([a]);
    expect(filterOpenCases([a, b], '', 'DISPATCHED')).toEqual([b]);
    expect(filterOpenCases([a, b], 'sba', '')).toEqual([a]);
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
