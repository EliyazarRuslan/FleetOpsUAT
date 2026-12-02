import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM_RULES } from '@/lib/formRules/catalog';
import { EMPTY_FORM } from './formDefaults';
import {
  deriveDetailingSections,
  requiredGaps,
  requiredHint,
  type SectionInput,
} from './sectionStatus';

const base: SectionInput = {
  form: { ...EMPTY_FORM, vehicleNumber: 'SGL1234A', jobPic: 'Ali', actionTaken: 'Washed', company: 'ACME' },
  fieldErrors: {},
  rules: DEFAULT_FORM_RULES,
  fieldsLocked: false,
  photosLocked: false,
  readingNeeded: false,
  currentKm: 12345,
  expenseErrors: [],
  outcome: { show: false, value: '', errors: {} },
  workshopPairs: [],
  photos: { saved: 0, onPhone: 0 },
};
const at = (over: Partial<SectionInput>) => deriveDetailingSections({ ...base, ...over });

describe('deriveDetailingSections', () => {
  it('keeps filled known-fact sections closed with a summary; opens Notes + Photos while working', () => {
    const s = at({});
    expect(s.customer).toMatchObject({ status: 'complete', defaultOpen: false, summary: 'ACME' });
    expect(s.vehicle.summary).toBe('12,345 km');
    expect(s.notes).toMatchObject({ status: 'complete', defaultOpen: true });
    expect(s.photos).toMatchObject({ status: 'optional', defaultOpen: true, statusText: 'No photos yet' });
    expect(s.claim.status).toBe('optional');
  });

  it('schedule summary carries date, HH:MM start, a differing slot and the address', () => {
    const form = { ...base.form, detailDate: '2026-10-13', startTime: '0930', timeSlot: 'AM', addressOfDetail: '1 Sample Road' };
    expect(at({ form }).schedule.summary).toBe('13 Oct 2026 · Start 09:30 · Slot AM · 1 Sample Road');
    // A slot that is the same time as the start is not repeated.
    expect(at({ form: { ...form, timeSlot: '9:30' } }).schedule.summary).toBe('13 Oct 2026 · Start 09:30 · 1 Sample Road');
  });

  it('a detailing visit is not asked for Action Taken: notes read from the remarks', () => {
    const rules = { ...DEFAULT_FORM_RULES, 'mobile-detailing-job': { ...DEFAULT_FORM_RULES['mobile-detailing-job'], actionTaken: false } };
    const s = at({ rules, actionTakenShown: false, form: { ...base.form, actionTaken: '', remarks: '' } });
    expect(s.notes.status).not.toBe('needs-input');
    expect(s.notes.summary).toBe('No remarks');
    expect(at({ rules, actionTakenShown: false, form: { ...base.form, actionTaken: '', remarks: 'Key left at guard house' } }).notes.summary).toBe('Key left at guard house');
  });

  it('opens a section with a missing required field', () => {
    const s = at({ form: { ...base.form, actionTaken: '' } });
    expect(s.notes.status).toBe('needs-input');
    expect(s.notes.summary).toBe('Action Taken not filled');
  });

  it('marks a section with a validation error as error (auto-open)', () => {
    const s = at({ fieldErrors: { overtimeStart: 'Enter both times.' }, expenseErrors: [null, 'Enter the amount.'] });
    expect(s.claim.status).toBe('error');
    expect(s.expenses.status).toBe('error');
  });

  it('read-only form: sections are locked and nothing auto-opens — but errors still show', () => {
    const s = at({ fieldsLocked: true, photosLocked: true, form: { ...base.form, actionTaken: '' } });
    expect(s.notes).toMatchObject({ status: 'locked', defaultOpen: false });
    expect(s.photos.defaultOpen).toBe(false);
  });

  it('a required reading opens Vehicle even before Start unlocks the fields', () => {
    expect(at({ fieldsLocked: true, readingNeeded: true }).vehicle.status).toBe('needs-input');
  });

  it("Vehicle needs input while the current hand-over's stage has nothing recorded (sign gates on)", () => {
    expect(at({ stageUnmarked: true }).vehicle.status).toBe('needs-input');
    // Recorded (or signed): fine for the section — signing is the buttons' job.
    expect(at({ stageUnmarked: false }).vehicle.status).toBe('complete');
    expect(at({}).vehicle.status).toBe('complete');
  });

  it('counts photos still on the phone in the summary', () => {
    const s = at({ photos: { saved: 2, onPhone: 1 } });
    expect(s.photos.statusText).toBe('3 photos');
    expect(s.photos.summary).toBe('1 on this phone');
  });

  it('Recovery Form: an unanswered outcome needs input', () => {
    const s = at({ outcome: { show: true, value: '', errors: { vehicleOutcome: 'Choose.' } } });
    expect(s.outcome).toMatchObject({ status: 'needs-input', summary: 'Not chosen yet' });
  });
});

describe('requiredGaps / requiredHint', () => {
  it('names the section and count of blank required fields', () => {
    const gaps = requiredGaps({ ...base, form: { ...base.form, jobPic: '', actionTaken: '' } });
    expect(gaps.map((g) => g.label)).toEqual(['Job PIC', 'Action Taken']);
    expect(requiredHint(gaps)).toBe('Fill 2 required fields: 1 in Job, 1 in Notes.');
    expect(requiredHint(gaps.slice(1))).toBe('Fill the 1 required field in Notes.');
  });

  it('nothing to fill while the form is read-only', () => {
    expect(requiredGaps({ ...base, fieldsLocked: true, form: { ...base.form, actionTaken: '' } })).toEqual([]);
    expect(requiredHint([])).toBeNull();
  });
});
