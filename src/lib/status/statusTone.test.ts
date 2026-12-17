import { describe, expect, it } from 'vitest';
import { statusLabel, statusLabelLegacy, statusTone } from './statusTone';

describe('statusTone', () => {
  it.each([
    ['Available', 'success'],
    ['Completed', 'success'],
    ['Reserved', 'neutral'],
    ['Reserved For Replacement', 'neutral'],
    ['Workshop', 'warning'],
    ['Short Term', 'info'],
    ['Replacement', 'info'],
    ['Interim', 'info'],
    ['Pending', 'warning'],
    ['PENDING_QC', 'warning'],
    ['Pending Repair', 'warning'],
    ['Overdue', 'danger'],
    ['Needs data', 'warning'],
    ['NOT CONFIGURED', 'neutral'],
    ['Check in', 'info'],
    ['Servicing', 'info'],
    ['Repair not done', 'danger'],
    ['NOT_READY', 'danger'],
    ['Cancelled', 'danger'],
    ['READY_RETURN', 'warning'],
    ['PICKED_UP', 'info'],
    ['RENTED_OUT', 'info'],
    ['RETURNED', 'success'],
    ['something unheard of', 'neutral'],
  ])('%s → %s', (status, tone) => {
    expect(statusTone(status)).toBe(tone);
  });

  it('never gives Workshop and Reserved the same tone', () => {
    expect(statusTone('Workshop')).not.toBe(statusTone('Reserved'));
  });

  it('is case- and separator-insensitive', () => {
    expect(statusTone('short_term')).toBe(statusTone('SHORT TERM'));
  });
});

describe('statusLabel', () => {
  it('keeps the printed voucher wording for mixed-case codes', () => {
    expect(statusLabelLegacy('EmailOutbound')).toBe('Emailoutbound');
    expect(statusLabelLegacy('OWN_DAMAGE')).toBe('Own damage');
  });

  it.each([
    ['B2B', 'B2b'],
    ['4WD', '4wd'],
    ['EmailOutbound', 'Email outbound'],
    ['IN_PROGRESS', 'In progress'],
    ['pendingQC', 'Pending QC'],
    ['QCReview', 'QC review'],
    ['REOPEN', 'Reopen'],
    ['SHORT_TERM', 'Short term'],
    ['Short Term', 'Short term'],
    ['PENDING_CCE', 'Pending CCE'],
    ['pending qc', 'Pending QC'],
    ['LT Standby', 'LT standby'],
    ['AIG Short Term', 'AIG short term'],
    ['C&C LOU', 'C&C LOU'],
    ['NOT CONFIGURED', 'Not configured'],
    ['check in', 'Check in'],
    ['FI_APPROVED', 'FI approved'],
    ['READY_RETURN', 'Ready to return'],
  ])('%s → %s', (raw, label) => {
    expect(statusLabel(raw)).toBe(label);
  });
});

describe('maintenance due and workflow statuses', () => {
  it('tones due states', () => {
    expect(statusTone('NOT_DUE')).toBe('success');
    expect(statusTone('DUE')).toBe('warning');
  });

  it('tones and labels workflow steps and history actions', () => {
    expect(statusTone('APPROVAL')).toBe('warning');
    expect(statusLabel('APPROVAL')).toBe('Awaiting approval');
    expect([statusTone('APPROVE'), statusLabel('APPROVE')]).toEqual(['success', 'Approved']);
    expect([statusTone('REJECT'), statusLabel('REJECT')]).toEqual(['danger', 'Rejected']);
    expect([statusTone('CANCEL'), statusLabel('CANCEL')]).toEqual(['danger', 'Cancelled']);
    expect([statusTone('ESCALATE'), statusLabel('ESCALATE')]).toEqual(['warning', 'Escalated']);
    expect([statusTone('START'), statusLabel('START')]).toEqual(['info', 'Started']);
    expect([statusTone('REASSIGN'), statusLabel('REASSIGN')]).toEqual(['info', 'Reassigned']);
  });
});

describe('severity levels', () => {
  it('tones medium and low severities', () => {
    expect(statusTone('MEDIUM')).toBe('warning');
    expect(statusTone('LOW')).toBe('info');
    expect(statusTone('CRITICAL')).toBe('danger');
  });
});

describe('claim and inspection review states', () => {
  it('tones submitted, reviewed, disputed and billed', () => {
    expect(statusTone('SUBMITTED')).toBe('info');
    expect(statusTone('reviewed')).toBe('info');
    expect(statusTone('DISPUTED')).toBe('danger');
    expect(statusTone('BILLED')).toBe('success');
  });
});
