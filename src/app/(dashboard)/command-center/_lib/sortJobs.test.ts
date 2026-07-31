import { describe, it, expect } from 'vitest';
import { ariaSortOf, nextSort, sortJobs, type SortState } from './sortJobs';
import type { DetailingJob } from './types';

const job = (over: Partial<DetailingJob>): DetailingJob => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  sn: 0,
  jobType: null, pitstopOrderId: null, jobPic: null, username: null, contactNumber: null,
  vehicleNumber: null, vehicleModel: null, replacementVehicle: null, replacementVehicleModel: null,
  backToBack: null, company: null, address: null, jobTime: null, jobScope: null, sendToWorkshop: null,
  pickUpBy: null, retBy: null, remarks: null, rplVehLocation: null, userEmail: null, detailId: null,
  detailLink: null, jobTiming: null, jobCreationDate: null, dateOfActualDetail: null,
  status: 'PENDING', taskStatus: null,
  ...over,
});

const vehicles = (jobs: DetailingJob[]) => jobs.map((j) => j.vehicleNumber);

describe('sortJobs', () => {
  const rows = [
    job({ vehicleNumber: 'SBA20B', jobTime: '13:30' }),
    job({ vehicleNumber: 'SBA3A', jobTime: '09:30' }),
    job({ vehicleNumber: 'SBA100C', jobTime: '11:30' }),
  ];

  it('leaves the board order untouched when no column is sorted', () => {
    expect(sortJobs(rows, null)).toBe(rows);
  });

  it('never mutates the input array', () => {
    const before = vehicles(rows);
    sortJobs(rows, { column: 'vehicleNumber', dir: 'desc' });
    expect(vehicles(rows)).toEqual(before);
  });

  it('sorts numerically inside vehicle numbers', () => {
    const asc = sortJobs(rows, { column: 'vehicleNumber', dir: 'asc' });
    expect(vehicles(asc)).toEqual(['SBA3A', 'SBA20B', 'SBA100C']);
    expect(vehicles(sortJobs(rows, { column: 'vehicleNumber', dir: 'desc' }))).toEqual(['SBA100C', 'SBA20B', 'SBA3A']);
  });

  it('sorts job time chronologically', () => {
    expect(vehicles(sortJobs(rows, { column: 'jobTime', dir: 'asc' }))).toEqual(['SBA3A', 'SBA100C', 'SBA20B']);
  });

  it('keeps blanks at the bottom in both directions', () => {
    const withBlanks = [
      job({ vehicleNumber: 'A', company: '' }),
      job({ vehicleNumber: 'B', company: 'Zeta' }),
      job({ vehicleNumber: 'C', company: null }),
      job({ vehicleNumber: 'D', company: 'Alpha' }),
    ];
    expect(vehicles(sortJobs(withBlanks, { column: 'company', dir: 'asc' })).slice(0, 2)).toEqual(['D', 'B']);
    expect(vehicles(sortJobs(withBlanks, { column: 'company', dir: 'desc' })).slice(0, 2)).toEqual(['B', 'D']);
    expect(vehicles(sortJobs(withBlanks, { column: 'company', dir: 'desc' })).slice(2).sort()).toEqual(['A', 'C']);
  });

  it('sorts status in lifecycle order, not alphabetically', () => {
    const statuses = [
      job({ vehicleNumber: 'done', status: 'COMPLETED' }),
      job({ vehicleNumber: 'new', status: 'PENDING' }),
      job({ vehicleNumber: 'wip', status: 'IN_PROGRESS' }),
    ];
    expect(vehicles(sortJobs(statuses, { column: 'status', dir: 'asc' }))).toEqual(['new', 'wip', 'done']);
  });

  it('reads workshop / scope / CCR off the first populated pair', () => {
    const pairs = [
      job({ vehicleNumber: 'X', workshopScopes: [{ workshop: 'Zeta WS', scope: 'Polish', ccr: 'Sam' }] }),
      job({ vehicleNumber: 'Y', workshopScopes: [{ workshop: 'Alpha WS', scope: 'Wash', ccr: 'Ben' }] }),
      // No pairs — the legacy single-value columns stand in.
      job({ vehicleNumber: 'Z', sendToWorkshop: 'Mid WS', jobScope: 'Detailing' }),
    ];
    expect(vehicles(sortJobs(pairs, { column: 'workshop', dir: 'asc' }))).toEqual(['Y', 'Z', 'X']);
    expect(vehicles(sortJobs(pairs, { column: 'ccr', dir: 'asc' })).slice(0, 2)).toEqual(['Y', 'X']);
  });
});

describe('nextSort', () => {
  it('cycles asc → desc → default order', () => {
    const asc = nextSort(null, 'company');
    expect(asc).toEqual({ column: 'company', dir: 'asc' });
    const desc = nextSort(asc, 'company');
    expect(desc).toEqual({ column: 'company', dir: 'desc' });
    expect(nextSort(desc, 'company')).toBeNull();
  });

  it('starts a new column at ascending', () => {
    expect(nextSort({ column: 'company', dir: 'desc' }, 'jobPic')).toEqual({ column: 'jobPic', dir: 'asc' });
  });
});

describe('ariaSortOf', () => {
  const sort: SortState = { column: 'company', dir: 'desc' };
  it('reports the active column only', () => {
    expect(ariaSortOf(sort, 'company')).toBe('descending');
    expect(ariaSortOf(sort, 'jobPic')).toBe('none');
    expect(ariaSortOf(null, 'company')).toBe('none');
  });
});
