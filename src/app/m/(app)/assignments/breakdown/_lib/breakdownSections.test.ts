import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM_RULES } from '@/lib/formRules/catalog';
import { INITIAL_BREAKDOWN_STATE } from '@/components/mobile/breakdown/types';
import {
  breakdownRequiredHint,
  breakdownSectionOf,
  deriveBreakdownSections,
  type BreakdownSectionInput,
} from './breakdownSections';

const filled = {
  ...INITIAL_BREAKDOWN_STATE,
  callTakenBy: 'Ali', model: 'Hilux', company: 'ACME', location: 'Tuas', breakdownDetails: 'Flat',
  actionTaken: 'Changed tyre', remarks: 'ok', replacementNeeded: false,
};
const base: BreakdownSectionInput = { state: filled, errors: {}, rules: DEFAULT_FORM_RULES, locked: false, photosPicked: 0 };

describe('breakdownSections', () => {
  it('maps fields to the section that renders them', () => {
    expect(breakdownSectionOf('towingVendor')).toBe('workshop');
    expect(breakdownSectionOf('obuNumber')).toBe('service');
    expect(breakdownSectionOf('overtimeEnd')).toBe('overtime');
    expect(breakdownSectionOf('actionTaken')).toBe('incident');
  });

  it('incident open first; workshop/service/overtime closed until needed', () => {
    const s = deriveBreakdownSections(base);
    expect(s.incident).toMatchObject({ status: 'complete', defaultOpen: true });
    expect(s.workshop).toMatchObject({ status: 'optional', defaultOpen: false, summary: 'Nothing entered' });
    expect(s.overtime.summary).toBe('No overtime');
    expect(breakdownRequiredHint(base)).toBeNull();
  });

  it('a blank required field opens its section and is named in the hint', () => {
    const i = { ...base, state: { ...filled, actionTaken: '', remarks: '' } };
    expect(deriveBreakdownSections(i).incident.status).toBe('needs-input');
    expect(breakdownRequiredHint(i)).toBe('Fill the 2 required fields in Breakdown / Accident.');
  });

  it('a half overtime pair is an error once validated', () => {
    const s = deriveBreakdownSections({ ...base, errors: { overtimeStart: 'Enter both' } });
    expect(s.overtime.status).toBe('error');
  });

  it('read-only report: locked, nothing missing', () => {
    const i = { ...base, locked: true, state: INITIAL_BREAKDOWN_STATE };
    expect(deriveBreakdownSections(i).incident).toMatchObject({ status: 'locked', defaultOpen: false });
    expect(breakdownRequiredHint(i)).toBeNull();
  });
});
