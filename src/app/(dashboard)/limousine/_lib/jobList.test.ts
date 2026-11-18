import { describe, expect, it } from 'vitest';
import { companyOfCustomerName, jobRowMatches, jobRowStatusMatches, sortJobRows, type JobRow } from './jobList';

const row = (over: Partial<JobRow>): JobRow => ({ id: 'x', company: 'Acme', date: '2026-09-30', time: '14:05', createdAt: '2026-09-30T01:00:00Z', assigned: false, ...over });

describe('companyOfCustomerName', () => {
  it('takes the bracketed company, else the whole name', () => {
    expect(companyOfCustomerName('Jane Tan (Acme Pte Ltd)')).toBe('Acme Pte Ltd');
    expect(companyOfCustomerName('Jane Tan')).toBe('Jane Tan');
  });
});

describe('jobRowMatches', () => {
  it('matches company, either date form and any time form', () => {
    const r = row({});
    for (const q of ['', 'acme', '30 sep', '2026-09-30', '1405hrs', '1405', '14:05', 'acme 1405']) expect(jobRowMatches(r, q)).toBe(true);
    expect(jobRowMatches(r, 'globex')).toBe(false);
    expect(jobRowMatches(r, 'acme oct')).toBe(false);
  });
  it('matches job IDs with or without the leading hash', () => {
    const r = row({ jobCode: '30092601' });
    expect(jobRowMatches(r, '30092601')).toBe(true);
    expect(jobRowMatches(r, '#30092601')).toBe(true);
    expect(jobRowMatches(r, 'acme #30092601')).toBe(true);
    expect(jobRowMatches(r, '30092602')).toBe(false);
  });
});

describe('sortJobRows', () => {
  const rows = [
    row({ id: 'a', company: 'beta', createdAt: '2026-09-30T03:00:00Z' }),
    row({ id: 'b', company: 'Alpha', createdAt: '2026-09-30T01:00:00Z' }),
    row({ id: 'c', company: 'alpha', createdAt: '2026-09-30T02:00:00Z' }),
  ];
  it('recent = newest created first', () => {
    expect(sortJobRows(rows, 'recent').map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });
  it('combines with the status filter (filter first, then sort)', () => {
    const mixed = [row({ id: 'u1', company: 'b', createdAt: '1' }), row({ id: 'a1', assigned: true, createdAt: '2' }), row({ id: 'u2', company: 'a', createdAt: '3' })];
    const unassigned = mixed.filter((r) => jobRowStatusMatches(r, 'unassigned'));
    expect(sortJobRows(unassigned, 'company').map((r) => r.id)).toEqual(['u2', 'u1']);
    expect(mixed.filter((r) => jobRowStatusMatches(r, 'assigned')).map((r) => r.id)).toEqual(['a1']);
    expect(mixed.filter((r) => jobRowStatusMatches(r, 'all'))).toHaveLength(3);
  });
  it('company = A–Z case-insensitive, newest first within a company', () => {
    expect(sortJobRows(rows, 'company').map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });
});
