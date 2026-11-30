import { describe, expect, it } from 'vitest';
import { findVoucherTemplate } from './registry';
import { BREAKDOWN_ACTIONS, BREAKDOWN_NATURES, SERVICE_BREAKDOWN_TEMPLATE } from './breakdownTemplate';
import { JOB_ONLY_VOUCHER_TYPES } from './types';

const t = SERVICE_BREAKDOWN_TEMPLATE;
const field = (section: string, key: string) =>
  t.sections.find((s) => s.key === section)?.fields.find((f) => f.key === key);

describe('Service Breakdown Form template', () => {
  it('is a job-only, class-less breakdown form', () => {
    expect(t).toMatchObject({
      id: 'service-breakdown',
      title: 'Service Breakdown Form',
      shortTitle: 'Service breakdown',
      category: 'BREAKDOWN',
      vehicleClass: null,
      legs: 'sequential',
      footnotes: [],
    });
    expect(findVoucherTemplate('service-breakdown')).toBe(t);
    expect(JOB_ONLY_VOUCHER_TYPES).toEqual(['service-breakdown']);
  });

  it('follows the paper form: breakdown, customer & vehicle, response, sign-off', () => {
    expect(t.sections.map((s) => s.key)).toEqual(['breakdown', 'vehicle', 'response', 'signoff']);
    expect(t.sections.flatMap((s) => s.signatures.map((slot) => [slot.key, slot.label, slot.signer]))).toEqual([
      ['breakdown-staff', 'Done by', 'STAFF'],
      ['breakdown-customer', 'Acknowledged by', 'CUSTOMER'],
    ]);
  });

  it('has no damage drawing anywhere', () => {
    expect(t.sections.some((s) => s.condition)).toBe(false);
  });

  it('offers the paper form’s choices, with "please state" on Others', () => {
    expect(BREAKDOWN_NATURES).toEqual([
      'Tyre punctured', 'Tyre damaged', 'Accident', 'AdBlue', 'Wiper',
      'Towing (outsource)', 'Tyre / battery (outsource)', 'Others',
    ]);
    expect(BREAKDOWN_ACTIONS).toEqual(['Fixed on site', 'Swap vehicle', 'Towed to workshop', 'Others']);
    expect(field('breakdown', 'nature')).toMatchObject({
      kind: 'selectDetail', options: BREAKDOWN_NATURES, detailLabel: 'Please state', flagged: ['Others'], detailOn: 'flagged', required: true,
    });
    expect(field('response', 'actionTaken')).toMatchObject({ kind: 'select', options: BREAKDOWN_ACTIONS, prefill: 'actionTaken', required: true });
  });

  it('fills from the job where it can', () => {
    expect(field('breakdown', 'activationDate')?.prefill).toBe('dispatchDate');
    expect(field('breakdown', 'activationTime')?.prefill).toBe('dispatchTime');
    expect(field('breakdown', 'location')?.prefill).toBe('address');
    expect(field('vehicle', 'vehicleNo')?.prefill).toBe('vehicleNumber');
    expect(field('vehicle', 'mileage')?.prefill).toBe('currentMileage');
    expect(field('vehicle', 'customerName')?.prefill).toBe('userName');
    expect(field('response', 'arrivedTime')?.prefill).toBe('arrivedTime');
    expect(field('response', 'completedTime')?.prefill).toBe('timeNow');
    expect(field('response', 'replacementNo')?.prefill).toBe('replacementVehicle');
    expect(field('signoff', 'staffName')?.prefill).toBe('ccrName');
  });
});
