import { describe, expect, it } from 'vitest';
import {
  CompletedFilterError,
  OUTCOME_APPLY,
  completedRecoveryExportRow,
  completedRecoveryWhere,
  parseCompletedRecoveryFilters,
  vehicleOutcomeOf,
} from './completedRecoveries';

const params = (q: string) => new URLSearchParams(q);

describe('parseCompletedRecoveryFilters', () => {
  it('reads trimmed search and ISO dates', () => {
    expect(parseCompletedRecoveryFilters(params('q=%20SNC%20&from=2026-10-01&to=2026-10-09'))).toEqual({
      q: 'SNC', from: '2026-10-01', to: '2026-10-09',
    });
  });

  it('treats missing or blank values as no filter', () => {
    expect(parseCompletedRecoveryFilters(params('from=&to='))).toEqual({ q: '', from: null, to: null });
  });

  it('caps search at 100 characters', () => {
    expect(parseCompletedRecoveryFilters(params(`q=${'a'.repeat(150)}`)).q).toHaveLength(100);
  });

  it('rejects a malformed or impossible date', () => {
    expect(() => parseCompletedRecoveryFilters(params('from=09/10/2026'))).toThrow(CompletedFilterError);
    expect(() => parseCompletedRecoveryFilters(params('to=2026-02-31'))).toThrow(CompletedFilterError);
  });

  it('rejects from after to', () => {
    expect(() => parseCompletedRecoveryFilters(params('from=2026-10-09&to=2026-10-01'))).toThrow(/after/);
  });
});

describe('completedRecoveryWhere', () => {
  it('always scopes to completed recovery jobs', () => {
    const { where, inputs } = completedRecoveryWhere({ q: '', from: null, to: null });
    expect(where).toContain("(j.time_slot = 'BREAKDOWN' OR j.detail_id LIKE 'CRSR%')");
    expect(where).toContain("j.status = 'COMPLETED'");
    expect(inputs).toEqual([]);
  });

  it('binds search and an inclusive completed-date range as parameters', () => {
    const { where, inputs } = completedRecoveryWhere({ q: 'SNC', from: '2026-10-01', to: '2026-10-09' });
    expect(where).toContain('j.vehicle_number LIKE @q');
    expect(where).toContain('j.updated_at >= @from');
    expect(where).toContain('j.updated_at < DATEADD(day, 1, @to)');
    expect(inputs.map((i) => [i.name, i.value])).toEqual([
      ['q', '%SNC%'], ['from', '2026-10-01'], ['to', '2026-10-09'],
    ]);
    expect(where).not.toContain('SNC');
  });
});

describe('vehicle outcome on completed recoveries', () => {
  it('reads the latest recorded outcome for every outcome kind', () => {
    for (const kind of ['RECOVERY_OUTCOME_FIXED', 'RECOVERY_OUTCOME_WORKSHOP', 'RECOVERY_OUTCOME_OUTSOURCED']) {
      expect(OUTCOME_APPLY).toContain(`'${kind}'`);
    }
    expect(OUTCOME_APPLY).toMatch(/TOP 1[\s\S]*ORDER BY a\.created_at DESC/);
  });

  it('maps a recorded outcome with who recorded it', () => {
    expect(
      vehicleOutcomeOf({
        outcome_action: 'RECOVERY_OUTCOME_WORKSHOP', outcome_destination: 'MV Changi',
        outcome_by: 'Farhan', outcome_at: new Date('2026-10-13T10:30:00Z'), tow_vendor: null,
      }),
    ).toEqual({
      vehicle_outcome: { outcome: 'WORKSHOP', destination: 'MV Changi', inferred: false, outsourceType: null },
      outcome_by: 'Farhan',
      outcome_at: '2026-10-13T10:30:00.000Z',
    });
  });

  it('infers Outsourced from the tow vendor on older jobs, without a recorder', () => {
    expect(
      vehicleOutcomeOf({ outcome_action: null, outcome_destination: null, outcome_by: null, outcome_at: null, tow_vendor: 'ABC Towing' }),
    ).toEqual({
      vehicle_outcome: { outcome: 'OUTSOURCED', destination: 'ABC Towing', inferred: true, outsourceType: null },
      outcome_by: null,
      outcome_at: null,
    });
  });

  it('is null when nothing was recorded', () => {
    expect(vehicleOutcomeOf({}).vehicle_outcome).toBeNull();
  });

  it('exports what was outsourced in its own column, blank for older rows', () => {
    const typed = completedRecoveryExportRow({ outcome_action: 'RECOVERY_OUTCOME_OUTSOURCED', outcome_destination: 'Towing · ABC' });
    expect(typed['Vehicle Outcome']).toBe('Outsourced · Towing · ABC');
    expect(typed['Outsource Type']).toBe('Towing');
    const old = completedRecoveryExportRow({ outcome_action: 'RECOVERY_OUTCOME_OUTSOURCED', outcome_destination: 'ABC' });
    expect(old['Outsource Type']).toBe('');
    expect(completedRecoveryExportRow({ outcome_action: 'RECOVERY_OUTCOME_FIXED' })['Outsource Type']).toBe('');
  });
});
