import { describe, expect, it } from 'vitest';
import {
  CompletedFilterError,
  completedRecoveryWhere,
  parseCompletedRecoveryFilters,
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
