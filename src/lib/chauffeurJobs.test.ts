import { describe, expect, it } from 'vitest';
import { chauffeurAssignee, chauffeurEndDate, chauffeurFareInput, chauffeurJobStatus, CHAUFFEUR_CODE_PREFIX, CHAUFFEUR_CODE_RE, nextChauffeurJobId } from './chauffeurJobs';
import { limousineJobIdDatePrefix, nextLimousineJobId } from './limousineTrip';
import { calculateChauffeurFare, type ChauffeurRates } from './limousineRates';

const rates: ChauffeurRates = { CHAUFFEUR_DAY: '45.00', CHAUFFEUR_NIGHT: '55.00', CHAUFFEUR_WEEKEND_PH: '80.00' };
const none = new Set<string>();

describe('chauffeur job codes', () => {
  it('are C + YYMMDD and the day\'s number in radix 32 (the Limousine logic)', () => {
    const datePrefix = limousineJobIdDatePrefix(new Date('2026-11-06T04:00:00Z'));
    expect(CHAUFFEUR_CODE_PREFIX).toBe('C');
    expect(nextChauffeurJobId(datePrefix, [])).toBe('C7P0AAH');
    expect(nextChauffeurJobId(datePrefix, ['C7P0AAH', 'C7P0AAJ'])).toBe('C7P0AAK');
    expect(CHAUFFEUR_CODE_RE.test('C7P0AAH')).toBe(true);
  });
  it('keep their own daily number, apart from Limousine IDs', () => {
    // Limousine IDs (with or without the L) and the older C + DDMMYY codes don't count.
    expect(nextChauffeurJobId('261106', ['L7P0AAJ', '7P0AAK', 'C06112601'])).toBe('C7P0AAH');
    expect(nextLimousineJobId('261106', ['C7P0AAJ'])).toBe('L7P0AAH');
  });
  it('still read codes issued before (C + DDMMYY + running number)', () => {
    expect(CHAUFFEUR_CODE_RE.test('C05102601')).toBe(true);
    expect(CHAUFFEUR_CODE_RE.test('05102601')).toBe(false);
    expect(CHAUFFEUR_CODE_RE.test('L7P0AAH')).toBe(false);
  });
});

describe('chauffeur job timing and status', () => {
  it('runs past midnight when the end is not after the start', () => {
    expect(chauffeurEndDate('2026-10-07', '09:00', '17:00')).toBe('2026-10-07');
    expect(chauffeurEndDate('2026-10-07', '22:00', '02:00')).toBe('2026-10-08');
    expect(chauffeurEndDate('2026-12-31', '23:00', '01:00')).toBe('2027-01-01');
  });
  it('is Unassigned without a driver, Assigned with one, Completed 24h after the end', () => {
    const job = { status: 'PENDING', driverName: '', jobDate: '2026-10-07', startTime: '09:00', endTime: '17:00' };
    expect(chauffeurJobStatus(job, new Date('2026-10-07T00:00:00Z'))).toBe('UNASSIGNED');
    expect(chauffeurJobStatus({ ...job, driverName: 'Ali' }, new Date('2026-10-07T00:00:00Z'))).toBe('ASSIGNED');
    // End 1700 SGT = 0900Z; +24h = 8 Oct 0900Z (24h after the start is not enough).
    expect(chauffeurJobStatus({ ...job, driverName: 'Ali' }, new Date('2026-10-08T01:00:00Z'))).toBe('ASSIGNED');
    expect(chauffeurJobStatus({ ...job, driverName: 'Ali' }, new Date('2026-10-08T08:59:59Z'))).toBe('ASSIGNED');
    expect(chauffeurJobStatus({ ...job, driverName: 'Ali' }, new Date('2026-10-08T09:00:00Z'))).toBe('COMPLETED');
    expect(chauffeurJobStatus({ ...job, status: 'COMPLETED' })).toBe('COMPLETED');
    // Unassigned never auto-completes.
    expect(chauffeurJobStatus(job, new Date('2027-01-01T00:00:00Z'))).toBe('UNASSIGNED');
  });
  it('Farm-Out is Assigned once a subcon is picked (the driver does not count)', () => {
    const job = { status: 'PENDING', driverName: 'Ali', jobDate: '2026-10-07', startTime: '09:00', endTime: '17:00', jobType: 'OUTSOURCE' as const, subconName: '' };
    const at = new Date('2026-10-07T00:00:00Z');
    expect(chauffeurJobStatus(job, at)).toBe('UNASSIGNED');
    expect(chauffeurJobStatus({ ...job, subconName: 'Top Limo' }, at)).toBe('ASSIGNED');
    expect(chauffeurJobStatus({ ...job, subconName: 'Top Limo' }, new Date('2026-10-08T09:00:00Z'))).toBe('COMPLETED');
    expect(chauffeurAssignee({ ...job, jobType: 'IN_HOUSE' })).toBe('Ali');
  });
  it('counts from the next day when the job runs past midnight', () => {
    const job = { status: 'PENDING', driverName: 'Ali', jobDate: '2026-10-07', startTime: '22:00', endTime: '02:00' };
    // End 8 Oct 0200 SGT = 7 Oct 1800Z; +24h = 8 Oct 1800Z.
    expect(chauffeurJobStatus(job, new Date('2026-10-08T17:59:59Z'))).toBe('ASSIGNED');
    expect(chauffeurJobStatus(job, new Date('2026-10-08T18:00:00Z'))).toBe('COMPLETED');
  });
});

describe('chauffeur job charges', () => {
  it('price start → end per minute from the hourly bands, min 8h, as one consolidated Chauffeur line', () => {
    // Wed 7 Oct 2026, 2100 → 0100 (4h used → 8h minimum): 2 day + 6 night.
    const r = calculateChauffeurFare(chauffeurFareInput({ jobDate: '2026-10-07', startTime: '21:00', endTime: '01:00' }), rates, none);
    expect(r.ok && r.lines).toEqual([{
      chargeType: 'CHAUFFEUR', cents: 2 * 4500 + 6 * 5500,
      description: 'Weekday non-midnight: 2 hrs × S$45/hr = S$90\n07-10-2026 2100hrs – 2300hrs (2 hrs)\n\nWeekday midnight: 6 hrs × S$55/hr = S$330\n07-10-2026 2300hrs – 08-10-2026 0500hrs (6 hrs)',
    }]);
  });
  it('adds Entering Malaysia from the job’s own Yes/No', () => {
    const input = chauffeurFareInput({ jobDate: '2026-10-07', startTime: '09:00', endTime: '17:00' });
    const yes = calculateChauffeurFare(input, rates, none, { enteringMalaysia: true, enteringMalaysiaCents: 10000 });
    expect(yes).toMatchObject({ ok: true, totalCents: 8 * 4500 + 10000 });
    expect(yes.ok && yes.lines[0].description.endsWith('Entering Malaysia: S$100')).toBe(true);
    expect(calculateChauffeurFare(input, rates, none, { enteringMalaysia: false, enteringMalaysiaCents: 10000 })).toMatchObject({ totalCents: 8 * 4500 });
  });
});
