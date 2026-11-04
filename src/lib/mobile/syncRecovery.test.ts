import { describe, expect, it } from 'vitest';
import { queueSummary } from './statusLanguage';
import { queuedWorkState, syncSubtitle, workRecoveryHint } from './syncRecovery';

describe('queuedWorkState', () => {
  it('uses the shared work states', () => {
    expect(queuedWorkState(true, false)).toBe('needs-retry');
    expect(queuedWorkState(false, true)).toBe('sending');
    expect(queuedWorkState(false, false)).toBe('saved-on-phone');
  });
});

describe('workRecoveryHint — plain-language next step for queued work', () => {
  it('explains waiting work online and offline', () => {
    expect(workRecoveryHint('saved-on-phone', 'detailing-report', undefined, true)).toBe('It sends automatically — or tap Retry now.');
    expect(workRecoveryHint('saved-on-phone', 'detailing-report', undefined, false)).toBe('It sends automatically when you are back online.');
  });

  it('asks to sign in again for an expired session', () => {
    expect(workRecoveryHint('needs-retry', 'customer-claim', 401, true)).toBe('Sign in again, then tap Retry now.');
    expect(workRecoveryHint('needs-retry', 'voucher-draft', 403, true)).toBe('Sign in again, then tap Retry now.');
  });

  it('never blames the session for a job-start 403', () => {
    expect(workRecoveryHint('needs-retry', 'job-start', 403, true)).not.toMatch(/sign in/i);
  });

  it('sends a mileage-refused write back to the job instead of a blind retry', () => {
    expect(workRecoveryHint('needs-retry', 'detailing-save', 400, true, true)).toBe(
      'Open the job, correct the Current Mileage, then submit again.',
    );
    expect(workRecoveryHint('needs-retry', 'detailing-save', 400, true)).toMatch(/office could not accept/);
  });

  it('never suggests discarding first for a server error', () => {
    expect(workRecoveryHint('needs-retry', 'breakdown-report', 500, true)).toMatch(/^Tap Retry now/);
  });
});

describe('syncSubtitle — same words as the header indicator', () => {
  it('matches queueSummary wording', () => {
    expect(syncSubtitle({ online: true, pending: 2, failed: 0 })).toBe(queueSummary({ online: true, pending: 2, failed: 0, storageError: false }).label);
    expect(syncSubtitle({ online: true, pending: 3, failed: 1 })).toBe('2 waiting to send · 1 needs retry');
    expect(syncSubtitle({ online: true, pending: 2, failed: 2 })).toBe('2 need retry');
    expect(syncSubtitle({ online: false, pending: 4, failed: 0 })).toBe('Offline — 4 waiting to send. They send when you reconnect.');
    expect(syncSubtitle({ online: true, pending: 0, failed: 0 })).toBeUndefined();
  });
});
