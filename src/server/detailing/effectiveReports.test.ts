import { describe, expect, it } from 'vitest';
import { effectiveReportPredicate, EFFECTIVE_REPORT_SQL } from './effectiveReports';

describe('effectiveReportPredicate', () => {
  it('defaults to the dr alias', () => {
    expect(EFFECTIVE_REPORT_SQL).toBe('dr.superseded_at IS NULL');
  });
  it('accepts another alias', () => {
    expect(effectiveReportPredicate('r')).toBe('r.superseded_at IS NULL');
  });
  it('rejects aliases that are not plain identifiers', () => {
    expect(() => effectiveReportPredicate('dr; DROP')).toThrow(/alias/);
  });
});
