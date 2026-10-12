import { describe, expect, it } from 'vitest';
import { createJobChecks, editJobChecks, jobFieldVisible, showReplacementDetails } from './jobFormFields';
import { missingFields } from '@/components/ui/form/missingFields';

describe('jobFieldVisible', () => {
  it('shows every field when adding', () => {
    expect(jobFieldVisible('create', 'timeSlot')).toBe(true);
    expect(jobFieldVisible('create', 'replacementDecision')).toBe(true);
  });
  it('hides fields the edit save does not accept', () => {
    expect(jobFieldVisible('edit', 'workshopScopes')).toBe(false);
    expect(jobFieldVisible('edit', 'sendToWorkshop')).toBe(false);
    expect(jobFieldVisible('edit', 'jobPic')).toBe(false);
    expect(jobFieldVisible('edit', 'retBy')).toBe(true);
    expect(jobFieldVisible('edit', 'company')).toBe(true);
  });
  it('edit saves the schedule and pick-up by like Add shows them', () => {
    expect(jobFieldVisible('edit', 'jobDate')).toBe(true);
    expect(jobFieldVisible('edit', 'timeSlot')).toBe(true);
    expect(jobFieldVisible('edit', 'pickUpBy')).toBe(true);
  });
});

describe('showReplacementDetails', () => {
  it('create: only after Yes', () => {
    expect(showReplacementDetails('create', { replacementDecision: 'NEEDED' })).toBe(true);
    expect(showReplacementDetails('create', { replacementDecision: 'NONE' })).toBe(false);
    expect(showReplacementDetails('create', {})).toBe(false);
  });
  it('edit: hidden only when the job said No and nothing is filled in', () => {
    expect(showReplacementDetails('edit', { replacementDecision: 'NONE' })).toBe(false);
    expect(showReplacementDetails('edit', { replacementDecision: 'NONE', backToBack: 'x' })).toBe(true);
    expect(showReplacementDetails('edit', { replacementDecision: '' })).toBe(true);
  });
});

describe('required checks', () => {
  it('create lists what blocks the submit, in form order', () => {
    const checks = createJobChecks({ timeSlot: '0930', date: '2026-07-13' }, false);
    expect(missingFields(checks)).toEqual(['Vehicle plate', 'Replacement vehicle', 'Workshop and job scope']);
  });
  it('create is clear once everything is filled', () => {
    const checks = createJobChecks({ vehicleNumber: 'SBA1', replacementDecision: 'NONE', timeSlot: '0930', date: '2026-07-13' }, true);
    expect(missingFields(checks)).toEqual([]);
  });
  it('edit needs the plate, date and time slot', () => {
    expect(missingFields(editJobChecks({ vehicleNumber: '', jobDate: '', timeSlot: '' }))).toEqual(['Vehicle plate', 'Date', 'Time slot']);
    expect(missingFields(editJobChecks({ vehicleNumber: 'SBA1', jobDate: '2026-10-12', timeSlot: '0930' }))).toEqual([]);
  });
});
