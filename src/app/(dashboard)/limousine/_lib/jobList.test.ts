import { describe, expect, it } from 'vitest';
import {
  companyOfCustomerName, DEFAULT_JOB_LIST_FILTERS, filterJobRows, jobRowInDateRange, jobRowMatchesFilters,
  jobRowStatusMatches, normalizeJobId, sortJobRows, type JobListFilters, type JobRow,
} from './jobList';

const row = (over: Partial<JobRow>): JobRow => ({ id: 'x', company: 'Acme', date: '2026-09-30', time: '14:05', createdAt: '2026-09-30T01:00:00Z', assigned: false, ...over });
const filters = (over: Partial<JobListFilters>): JobListFilters => ({ ...DEFAULT_JOB_LIST_FILTERS, ...over });

describe('companyOfCustomerName', () => {
  it('takes the bracketed company, else the whole name', () => {
    expect(companyOfCustomerName('Jane Tan (Acme Pte Ltd)')).toBe('Acme Pte Ltd');
    expect(companyOfCustomerName('Jane Tan')).toBe('Jane Tan');
  });
});

describe('DEFAULT_JOB_LIST_FILTERS', () => {
  it('shows every job, nearest job date first', () => {
    expect(DEFAULT_JOB_LIST_FILTERS).toEqual({ dateFrom: '', dateTo: '', status: 'all', company: '', jobId: '', sort: 'nearest' });
  });
});

describe('jobRowStatusMatches — a Completed job moves on with its invoice', () => {
  const done = row({ id: 'd', assigned: true, completed: true });
  const created = row({ id: 'c', assigned: true, completed: true, invoice: 'created' });
  const billed = row({ id: 'b', assigned: true, completed: true, invoice: 'billed' });
  const open = row({ id: 'a', assigned: true });
  const all = [done, created, billed, open];
  it('Completed, Invoice Created and Invoice Billed each keep the jobs whose pill reads it', () => {
    expect(all.filter((r) => jobRowStatusMatches(r, 'completed')).map((r) => r.id)).toEqual(['d']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'invoice-created')).map((r) => r.id)).toEqual(['c']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'invoice-billed')).map((r) => r.id)).toEqual(['b']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'assigned')).map((r) => r.id)).toEqual(['a']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'all')).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a']);
  });
  it('an invoice on a job not (yet) Completed does not change its status', () => {
    const invoicedOpen = row({ id: 'x', assigned: true, invoice: 'created' });
    expect(jobRowStatusMatches(invoicedOpen, 'assigned')).toBe(true);
    expect(jobRowStatusMatches(invoicedOpen, 'invoice-created')).toBe(false);
  });
  it('combines with the other filters', () => {
    expect(filterJobRows([...all, row({ id: 'b2', company: 'Globex', completed: true, assigned: true, invoice: 'billed' })], filters({ status: 'invoice-billed', company: 'glob' })).map((r) => r.id)).toEqual(['b2']);
  });
});

describe('jobRowStatusMatches', () => {
  const unassigned = row({ id: 'u' });
  const inHouse = row({ id: 'a', assigned: true });
  const farmOut = row({ id: 'f', assigned: true, farmOut: true });
  it('All keeps every job; Unassigned, Assigned (in-house) and Farm-Out Assigned (subcon) each keep their own', () => {
    const all = [unassigned, inHouse, farmOut];
    expect(all.filter((r) => jobRowStatusMatches(r, 'all')).map((r) => r.id)).toEqual(['u', 'a', 'f']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'unassigned')).map((r) => r.id)).toEqual(['u']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'assigned')).map((r) => r.id)).toEqual(['a']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'farm-out')).map((r) => r.id)).toEqual(['f']);
  });
  it('Completed keeps only completed jobs, and the other statuses leave them out', () => {
    const done = row({ id: 'c', assigned: true, completed: true });
    const all = [unassigned, inHouse, farmOut, done];
    expect(all.filter((r) => jobRowStatusMatches(r, 'all')).map((r) => r.id)).toEqual(['u', 'a', 'f', 'c']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'completed')).map((r) => r.id)).toEqual(['c']);
    expect(all.filter((r) => jobRowStatusMatches(r, 'assigned')).map((r) => r.id)).toEqual(['a']);
  });
});

describe('header search helpers', () => {
  it('normalizeJobId drops a leading # and spaces, case ignored', () => {
    expect(normalizeJobId(' #7P0uvt ')).toBe('7p0uvt');
  });
  it('the Company filter matches the account code or the full company name', () => {
    const r = row({ company: 'TEST-ACCOUNT-003', companyName: 'Acme Pte Ltd' });
    expect(jobRowMatchesFilters(r, { ...DEFAULT_JOB_LIST_FILTERS, company: 'acme' })).toBe(true);
    expect(jobRowMatchesFilters(r, { ...DEFAULT_JOB_LIST_FILTERS, company: 'account-003' })).toBe(true);
    expect(jobRowMatchesFilters(r, { ...DEFAULT_JOB_LIST_FILTERS, company: 'other' })).toBe(false);
  });
});

describe('jobRowInDateRange', () => {
  it('is inclusive at both ends; open bounds match everything on that side', () => {
    const r = row({ date: '2026-09-30' });
    expect(jobRowInDateRange(r, '2026-09-30', '2026-09-30')).toBe(true);
    expect(jobRowInDateRange(r, '2026-10-01', '')).toBe(false);
    expect(jobRowInDateRange(r, '', '2026-09-29')).toBe(false);
    expect(jobRowInDateRange(r, '', '')).toBe(true);
  });
  it('a job running past midnight counts on its dropoff day too', () => {
    const r = row({ date: '2026-09-30', dropoffDate: '2026-10-01' });
    expect(jobRowInDateRange(r, '2026-10-01', '2026-10-05')).toBe(true);
  });
});

describe('jobRowMatchesFilters', () => {
  const r = row({ jobCode: '30092601', company: 'Acme Pte Ltd' });
  it('company is a case-insensitive part match', () => {
    expect(jobRowMatchesFilters(r, filters({ company: 'acme' }))).toBe(true);
    expect(jobRowMatchesFilters(r, filters({ company: 'pte' }))).toBe(true);
    expect(jobRowMatchesFilters(r, filters({ company: 'globex' }))).toBe(false);
  });
  it('job ID matches with or without the leading hash, in part', () => {
    for (const q of ['30092601', '#30092601', '0926', ' 3009 ']) expect(jobRowMatchesFilters(r, filters({ jobId: q }))).toBe(true);
    expect(jobRowMatchesFilters(r, filters({ jobId: '30092602' }))).toBe(false);
    expect(jobRowMatchesFilters(row({ jobCode: null }), filters({ jobId: '1' }))).toBe(false);
  });
  it('every filter must match', () => {
    expect(jobRowMatchesFilters(r, filters({ company: 'acme', jobId: '3009', dateFrom: '2026-09-01', dateTo: '2026-09-30' }))).toBe(true);
    expect(jobRowMatchesFilters(r, filters({ company: 'acme', status: 'assigned' }))).toBe(false);
  });
});

describe('sortJobRows', () => {
  const now = new Date('2026-09-30T12:00:00');
  const rows = [
    row({ id: 'nextWeek', company: 'beta', date: '2026-10-07', time: '09:00', createdAt: '3' }),
    row({ id: 'yesterday', company: 'Alpha', date: '2026-09-29', time: '18:00', createdAt: '1' }),
    row({ id: 'soon', company: 'alpha', date: '2026-09-30', time: '14:00', createdAt: '2' }),
  ];
  it('nearest = job date and time closest to now first, past or upcoming', () => {
    expect(sortJobRows(rows, 'nearest', now).map((r) => r.id)).toEqual(['soon', 'yesterday', 'nextWeek']);
  });
  it('recent = newest created first', () => {
    expect(sortJobRows(rows, 'recent', now).map((r) => r.id)).toEqual(['nextWeek', 'soon', 'yesterday']);
  });
  it('company = A–Z case-insensitive, nearest first within a company', () => {
    expect(sortJobRows(rows, 'company', now).map((r) => r.id)).toEqual(['soon', 'yesterday', 'nextWeek']);
  });
  it('filterJobRows filters, then sorts', () => {
    expect(filterJobRows(rows, filters({ company: 'alpha' }), now).map((r) => r.id)).toEqual(['soon', 'yesterday']);
  });
});
