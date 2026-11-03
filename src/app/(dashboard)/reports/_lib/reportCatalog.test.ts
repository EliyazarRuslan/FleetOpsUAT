import { describe, expect, it } from 'vitest';
import { filterReports, groupReports, readReports, type ReportMeta } from './reportCatalog';

const REPORTS: ReportMeta[] = [
  { key: 'volume', group: 'management', label: 'Monthly Volume', description: 'Jobs opened and closed per day' },
  { key: 'spend', group: 'management', label: 'Vendor Spend', description: 'Outsourced repair cost by vendor' },
  { key: 'board', group: 'manager', label: "Today's Board", description: 'Live status of every open job' },
];

describe('filterReports', () => {
  it('returns every report for an empty or blank query', () => {
    expect(filterReports(REPORTS, '')).toHaveLength(3);
    expect(filterReports(REPORTS, '   ')).toHaveLength(3);
  });

  it('matches the name case-insensitively', () => {
    expect(filterReports(REPORTS, 'VENDOR').map((r) => r.key)).toEqual(['spend']);
  });

  it('matches the description', () => {
    expect(filterReports(REPORTS, 'live status').map((r) => r.key)).toEqual(['board']);
  });

  it('matches the group title', () => {
    expect(filterReports(REPORTS, 'direct manager').map((r) => r.key)).toEqual(['board']);
  });

  it('requires every term to match', () => {
    expect(filterReports(REPORTS, 'vendor live')).toEqual([]);
  });
});

describe('groupReports', () => {
  it('keeps group order and drops empty groups', () => {
    const grouped = groupReports(REPORTS.filter((r) => r.group === 'manager'));
    expect(grouped.map((g) => g.group.id)).toEqual(['manager']);
    expect(groupReports(REPORTS).map((g) => g.reports.length)).toEqual([2, 1]);
  });
});

describe('readReports', () => {
  it('accepts both registry shapes', () => {
    expect(readReports({ data: REPORTS })).toHaveLength(3);
    expect(readReports({ success: true, data: { reports: REPORTS } })).toHaveLength(3);
    expect(readReports(undefined)).toEqual([]);
  });
});
