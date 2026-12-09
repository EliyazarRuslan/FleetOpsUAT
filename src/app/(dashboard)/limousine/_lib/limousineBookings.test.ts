import { describe, expect, it } from 'vitest';
import type { ChauffeurJob } from '@/lib/chauffeurJobs';
import {
  composeBookingNotes, formatDropoffTimeLine, formatJobCodeLine, formatJobTypeLines, formatPickupTimeLine, formatServiceTypeLine, formatStopLines,
} from '@/lib/limousineTrip';
import {
  companyOptionsOf, dropoffDateOf, EMPTY_JOB_FORM, fareFactsOf, findSearchJob, isEditableJob, jobFormOf, jobIdOptionsOf, jobIdPreviewOf,
  jobRowsOf, mileageSummary, searchJobsOf, type Booking, type LimousineAccount, type SearchJob,
} from './limousineBookings';

const stop = (detail: string) => [{ locationType: 'NON_AIRPORT' as const, detail }];
const transferNotes = composeBookingNotes([
  formatJobCodeLine('ABC123'), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('09:00'),
  ...formatStopLines('PICKUP', stop('Hotel')), ...formatStopLines('DROPOFF', stop('Airport')),
], undefined);
const disposalNotes = composeBookingNotes([
  formatServiceTypeLine('DISPOSAL'), formatPickupTimeLine('10:00'), formatDropoffTimeLine('18:00'), ...formatStopLines('PICKUP', stop('Office')),
  ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' }),
], 'VIP');

const booking = (over: Partial<Booking> = {}): Booking => ({
  id: 'b1', assetnum: '', customer_name: 'Acme Pte Ltd - Bob', customer_code: 'acc-1', start_date: '2026-04-01T00:00:00', end_date: '2026-04-02T00:00:00',
  status: 'PENDING', notes: transferNotes, created_at: '2026-03-01', ...over,
});
const account = { id: 'acc-1', account_code: 'ACME', company_name: 'Acme Pte Ltd' } as LimousineAccount;
const accounts = new Map([[account.id, account]]);
const NOW = new Date('2026-03-15T08:00:00+08:00');

describe('stored job facts', () => {
  it('keeps an end date only for a Disposal or a timed Transfer', () => {
    expect(dropoffDateOf(booking())).toBeNull();
    expect(dropoffDateOf(booking({ notes: disposalNotes }))).toBe('2026-04-02');
  });

  it('edits only Pending (or Completed) jobs with trip lines', () => {
    expect(isEditableJob(booking(), 'ASSIGNED')).toBe(true);
    expect(isEditableJob(booking({ status: 'CANCELLED' }), 'ASSIGNED')).toBe(false);
    expect(isEditableJob(booking({ notes: 'free text' }), 'ASSIGNED')).toBe(false);
    expect(isEditableJob(booking({ status: 'COMPLETED' }), 'COMPLETED')).toBe(true);
  });

  it('builds the fare facts for Edit Charges', () => {
    expect(fareFactsOf(booking({ notes: null }))).toBeNull();
    expect(fareFactsOf(booking({ notes: disposalNotes }))).toMatchObject({ serviceType: 'DISPOSAL', accountId: 'acc-1', pickupDate: '2026-04-01', dropoffDate: '2026-04-02', dropoffTime: '18:00' });
    expect(fareFactsOf(booking())).toMatchObject({ serviceType: 'TRANSFER', dropoffDate: null, dropoffTime: null });
  });

  it('summarises mileage readings', () => {
    expect(mileageSummary(null, null)).toBe('');
    expect(mileageSummary(12345, null)).toBe('Start 12,345');
    expect(mileageSummary(100, 165)).toBe('Start 100 · End 165 (65)');
  });

  it('fills the job form from a stored job', () => {
    expect(jobFormOf(booking({ notes: disposalNotes }))).toMatchObject({ serviceType: 'DISPOSAL', pickupDate: '2026-04-01', pickupTime: '1000', dropoffDate: '2026-04-02', dropoffTime: '1800', notes: 'VIP' });
    expect(EMPTY_JOB_FORM.serviceType).toBe('');
  });
});

describe('jobIdPreviewOf', () => {
  it('shows the load state, then the next ID', () => {
    expect(jobIdPreviewOf({ isError: true, isLoading: false, hasData: false }, [], NOW).value).toBe('Unavailable');
    expect(jobIdPreviewOf({ isError: false, isLoading: true, hasData: false }, [], NOW).value).toBe('Loading…');
    expect(jobIdPreviewOf({ isError: false, isLoading: false, hasData: true }, [booking()], NOW).value).toMatch(/\S/);
  });
});

describe('lists and searches', () => {
  const chauffeur = { id: 'c1', jobCode: 'CH0001', accountId: 'acc-1', accountName: 'Acme', jobDate: '2026-04-03', startTime: '08:00', endTime: '10:00', status: 'PENDING', driverName: '' } as unknown as ChauffeurJob;

  it('makes one row per job, with the account code as company', () => {
    const [row] = jobRowsOf([booking({ notes: disposalNotes })], accounts, NOW);
    expect(row).toMatchObject({ id: 'b1', company: 'ACME', companyName: 'Acme Pte Ltd', date: '2026-04-01', time: '10:00', farmOut: true });
  });

  it('finds jobs by Job ID', () => {
    const jobs = searchJobsOf([booking(), booking({ id: 'b2', notes: disposalNotes })], [chauffeur], accounts, NOW);
    expect(jobs.map((j) => [j.kind, j.jobCode])).toEqual([['limousine', 'ABC123'], ['chauffeur', 'CH0001']]);
    expect(jobIdOptionsOf(jobs, '#abc')).toEqual([expect.objectContaining({ key: 'limousine:b1', primary: '#ABC123' })]);
    expect(jobIdOptionsOf(jobs, '')).toEqual([]);
  });

  it('picks the searched job, or says why not', () => {
    const jobs: SearchJob[] = [
      { kind: 'limousine', id: 'a', jobCode: 'AA1001', company: 'X', date: '', statusLabel: '', start: null, unassigned: false },
      { kind: 'limousine', id: 'b', jobCode: 'AA1002', company: 'X', date: '', statusLabel: '', start: null, unassigned: false },
    ];
    expect(findSearchJob(jobs, 'aa1002', null)).toEqual({ job: jobs[1] });
    expect(findSearchJob(jobs, 'aa', 'limousine:a')).toEqual({ job: jobs[0] });
    expect(findSearchJob(jobs, 'aa', null)).toEqual({ message: '2 jobs match — pick one from the list.' });
    expect(findSearchJob(jobs, '#ZZ', null)).toEqual({ message: 'No job #ZZ.' });
  });

  it('finds companies by code or name', () => {
    expect(companyOptionsOf([account], 'acme pte')).toEqual([{ key: 'acc-1', primary: 'ACME', secondary: 'Acme Pte Ltd' }]);
    expect(companyOptionsOf([account], 'nothing')).toEqual([]);
  });
});
