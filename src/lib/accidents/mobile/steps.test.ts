import { describe, expect, it } from 'vitest';
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { issuesByStep, signIssues, STEPS } from './steps';
import type { DraftForm } from './draft';

const complete = (): DraftForm => {
  const f = fullForm() as unknown as DraftForm;
  return { ...f, sketch: { mode: 'DRAWN', circumstances: 'x' } };
};

describe('signIssues', () => {
  it('seven steps in paper order', () => {
    expect(STEPS.map((s) => s.label)).toEqual(['Accident', 'Driver', 'Conditions', 'Other parties', 'Sketch & story', 'Photos', 'Review & sign']);
  });

  it('a complete draft with an uploaded sketch has nothing missing', () => {
    expect(signIssues(complete(), {}, true, 'Ahmad')).toEqual([]);
  });

  it('a sketch not uploaded yet is a sketch-step issue', () => {
    const issues = signIssues(complete(), {}, false, 'Ahmad');
    expect(issues.map((i) => i.step)).toEqual(['sketch']);
  });

  it('an NRIC the server already holds counts as present; a missing one is a driver issue', () => {
    const f = complete();
    delete f.driver!.nric;
    expect(signIssues(f, { driver: 'S****567D' }, true, 'Ahmad')).toEqual([]);
    expect(issuesByStep(signIssues(f, {}, true, 'Ahmad')).driver.map((i) => i.path)).toEqual(['driver.nric']);
  });

  it('an empty draft reports every step that needs input', () => {
    const steps = new Set(signIssues({}, {}, false, 'Ahmad').map((i) => i.step));
    expect([...steps].sort()).toEqual(['accident', 'conditions', 'driver', 'parties', 'review', 'sketch']);
  });

  it('declaration ticks are review-step issues', () => {
    const f = { ...complete(), declaration: { pdpaAcknowledged: false, declarationAccepted: true } };
    expect(issuesByStep(signIssues(f, {}, true, 'Ahmad')).review.length).toBeGreaterThan(0);
  });
});
