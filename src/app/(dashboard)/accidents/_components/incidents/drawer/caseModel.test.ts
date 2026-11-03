import { describe, expect, it } from 'vitest';
import type { IncidentCaseDto } from '@/lib/accidents/web/types';
import { fieldText, fieldValue, historyEvents, pipelineMoves } from './caseModel';

const kase = (over: Partial<IncidentCaseDto> = {}): IncidentCaseDto => ({
  id: 'c1', incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A', vehicleModel: null, status: 'TOWED', severity: 'MAJOR',
  section: 'Active Backlog', description: null, rentalAgreementNo: null, driverName: 'Tan', customerId: null, customer: null, mxAccidentNo: null,
  timeline: {
    accidentAt: '2026-10-22T00:15:00.000Z', notifiedAt: null, reportFiledAt: null, claimSubmittedAt: null, surveyorAt: null,
    repairApprovedAt: null, vehicleReturnedAt: null, clearedAt: null,
  },
  insurance: { insurer: 'NTUC', policyNo: null, coverage: 'TPFT', claiming: null, claimStatus: 'DISPUTED', claimOutcome: null, disputeReason: null },
  repair: { workshop: null, workshopJobId: null, estReadyDate: '2026-10-31T16:00:00.000Z', dateInWs: null, dateReturn: null, daysInWs: null },
  daysDown: 1, createdAt: '', updatedAt: '', ...over,
});

describe('fieldValue / fieldText', () => {
  it('gives SGT picker values for edits and labels for reading', () => {
    expect(fieldValue(kase(), 'accidentAt')).toBe('2026-10-22T08:15');
    expect(fieldValue(kase(), 'estReadyDate')).toBe('2026-11-01');
    expect(fieldValue(kase(), 'coverage')).toBe('TPFT');
    expect(fieldValue(kase(), 'policyNo')).toBe('');
    expect(fieldText(kase(), 'coverage')).toBe('Third party, fire & theft');
    expect(fieldText(kase(), 'claimStatus')).toBe('Disputed');
    expect(fieldText(kase(), 'severity')).toBe('Major');
    expect(fieldText(kase(), 'driverName')).toBe('Tan');
    expect(fieldText(kase(), 'surveyorAt')).toBe('');
  });
});

describe('pipelineMoves', () => {
  it('forward steps are primary, corrections go back', () => {
    expect(pipelineMoves('TOWED')).toEqual([
      { to: 'REPORTED', forward: false, label: 'Back to reported' },
      { to: 'IN_WORKSHOP', forward: true, label: 'Move to in workshop' },
    ]);
    expect(pipelineMoves('CLOSED')).toEqual([{ to: 'REPORTED', forward: false, label: 'Back to reported' }]);
  });
});

describe('historyEvents', () => {
  it('newest first with readable titles', () => {
    const rows = historyEvents([
      { id: 1, kind: 'STATUS', from: null, to: 'REPORTED', note: 'Case opened', actorName: 'Ahmad', at: '2026-10-22T00:00:00Z' },
      { id: 2, kind: 'FIELD', from: null, to: 'SUBMITTED', note: 'Claim status', actorName: 'Shirleen', at: '2026-10-22T01:00:00Z' },
      { id: 3, kind: 'NRIC_REVEAL', from: null, to: 'driver', note: 'Insurer asked', actorName: 'Shirleen', at: '2026-10-22T02:00:00Z' },
    ]);
    expect(rows.map((r) => r.title)).toEqual(['NRIC revealed (driver)', 'Claim status changed', 'Opened · Reported']);
    expect(rows[1].detail).toBe('— → SUBMITTED');
    expect(rows[0].tone).toBe('warning');
  });
});
