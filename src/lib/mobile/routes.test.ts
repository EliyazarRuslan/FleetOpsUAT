import { describe, expect, it } from 'vitest';
import {
  agreementSignRoute,
  agreementBackRoute,
  MOBILE_DETAIL_ROUTES,
  breakdownFormRoute,
  detailingFormRoute,
  recoveryDetailRoute,
  recoveryJobFormRoute,
  voucherFormRoute,
  accidentReportRoute,
  completedRoute,
} from './routes';

describe('mobile detail routes', () => {
  it('puts the record id in the query string so every route stays static', () => {
    expect(breakdownFormRoute('42')).toBe('/m/assignments/breakdown?id=42');
    expect(detailingFormRoute('42')).toBe('/m/assignments/detailing?id=42');
    expect(recoveryDetailRoute('42')).toBe('/m/recoveries/detail?id=42');
    expect(recoveryJobFormRoute('42')).toBe('/m/recoveries/job?id=42');
    expect(voucherFormRoute(7)).toBe('/m/voucher-forms/detail?id=7');
  });

  it('encodes ids that are not URL-safe', () => {
    expect(breakdownFormRoute('a/b c')).toBe('/m/assignments/breakdown?id=a%2Fb%20c');
  });

  it('adds review=1 only when review mode is requested', () => {
    expect(recoveryJobFormRoute('9', { review: true })).toBe('/m/recoveries/job?id=9&review=1');
    expect(recoveryJobFormRoute('9', { review: false })).toBe('/m/recoveries/job?id=9');
  });

  it('exposes the bare pathnames for the service-worker precache list', () => {
    expect(MOBILE_DETAIL_ROUTES).toEqual([
      '/m/assignments/breakdown',
      '/m/assignments/detailing',
      '/m/recoveries/detail',
      '/m/recoveries/job',
      '/m/voucher-forms/detail',
      '/m/accidents/report',
      '/m/assignments/detailing/agreement',
    ]);
  });

  it('the agreement sign screen opens by job id', () => {
    expect(agreementSignRoute('7')).toBe('/m/assignments/detailing/agreement?id=7');
  });

  it('the sign screen opened from the rentals lane goes back there', () => {
    expect(agreementSignRoute('7', { from: 'rentals' })).toBe('/m/assignments/detailing/agreement?id=7&from=rentals');
    expect(agreementBackRoute('7', 'rentals')).toBe('/m/rentals?jobId=7');
    expect(agreementBackRoute('J 1', 'rentals')).toBe('/m/rentals?jobId=J%201');
    expect(agreementBackRoute('7', null)).toBe('/m/assignments/detailing?id=7');
    expect(agreementBackRoute('7', 'elsewhere')).toBe('/m/assignments/detailing?id=7');
  });

  it('accident statements open by id or client ref', () => {
    expect(accidentReportRoute('cr-0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('/m/accidents/report?id=cr-0f8fad5b-d9cb-469f-a165-70867728950e');
  });
});

describe('completed jobs route', () => {
  it('carries the open segment in ?tab= on one static path', () => {
    expect(completedRoute('jobs')).toBe('/m/completed?tab=jobs');
    expect(completedRoute('recovery')).toBe('/m/completed?tab=recovery');
  });
});
