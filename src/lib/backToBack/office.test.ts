import { describe, expect, it } from 'vitest';
import { BACK_TO_BACK_STATUS_LABELS, backToBackCreatedToast, commandCenterJobHref } from './office';

const payload = {
  id: 77, sourceJobId: 'job-r', bJobId: 'job-b', company: 'Acme Pte Ltd',
  customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B', actualVehicle: 'SKC9012C', reason: 'NOT_ON_SITE',
};

describe('backToBackCreatedToast', () => {
  it('uses the exact copy, with a View link to R’s job', () => {
    expect(backToBackCreatedToast(payload)).toEqual({
      message: 'Back-To-Back at Acme Pte Ltd: SNB1234A returned, SKC9012C collected instead of SKA5678B. '
        + 'Reason: Replacement vehicle not on site. Replacement SKA5678B needs rescheduling.',
      action: { label: 'View', href: '/command-center?job=job-r' },
    });
  });

  it('prefers the reason line (Other with its text)', () => {
    const t = backToBackCreatedToast({ ...payload, reason: 'OTHER', reasonLine: 'Other: gate locked' });
    expect(t?.message).toContain('Reason: Other: gate locked.');
  });

  it('falls back for a missing company or unknown reason; null without the plates', () => {
    const t = backToBackCreatedToast({ ...payload, company: ' ', reason: 'NOPE' });
    expect(t?.message).toContain('Back-To-Back at the customer:');
    expect(t?.message).toContain('Reason: Not given.');
    expect(backToBackCreatedToast({ ...payload, actualVehicle: '' })).toBeNull();
    expect(backToBackCreatedToast(null)).toBeNull();
  });

  it('encodes the job id in the link', () => {
    expect(commandCenterJobHref('a b&c')).toBe('/command-center?job=a%20b%26c');
  });
});

describe('BACK_TO_BACK_STATUS_LABELS', () => {
  it('shows an OPEN row as “Pending reschedule” (spec wording); closed/undone unchanged', () => {
    expect(BACK_TO_BACK_STATUS_LABELS).toEqual({ OPEN: 'Pending reschedule', CLOSED: 'Closed', UNDONE: 'Undone' });
  });
});
