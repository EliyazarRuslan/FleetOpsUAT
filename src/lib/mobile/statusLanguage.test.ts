import { describe, expect, it } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import {
  ACTION_EFFECT,
  CAPTURE_STATUS,
  EVIDENCE_STATUS,
  photoRecoveryHint,
  receiptHeadline,
  resolveCaptureState,
  VISIT_STATUS,
  WORK_STATUS,
  queueSummary,
  resolveEvidenceState,
  resolveVisitState,
  resolveWorkState,
  workStateFromQueue,
  workStateFromQueued,
} from './statusLanguage';

const NOW = 1_800_000_000_000;

const item = (over: Partial<QueuedItem> = {}): QueuedItem => ({
  id: over.id ?? 'q1',
  url: '/api/mobile/assignments/J1/report',
  method: 'POST',
  body: {},
  kind: 'detailing-report',
  createdAt: NOW - 60_000,
  ...over,
});

const ALL_WORK_LABELS = Object.values(WORK_STATUS).map((w) => w.label.toLowerCase());

describe('WORK_STATUS wording', () => {
  it('uses the agreed labels', () => {
    expect(WORK_STATUS['saved-on-phone'].label).toBe('Saved on this phone');
    expect(WORK_STATUS.sending.label).toBe('Sending');
    expect(WORK_STATUS.submitted.label).toBe('Submitted');
    expect(WORK_STATUS['needs-retry'].label).toBe('Needs retry');
    expect(WORK_STATUS.approved.label).toBe('Approved');
    expect(WORK_STATUS.rejected.label).toBe('Rejected');
    expect(WORK_STATUS.paid.label).toBe('Paid');
  });

  it('never words local states as submitted or completed', () => {
    for (const s of ['saved-on-phone', 'sending', 'needs-retry'] as const) {
      const text = `${WORK_STATUS[s].label} ${WORK_STATUS[s].detail}`.toLowerCase();
      expect(text).not.toMatch(/submitted|completed|approved|paid/);
    }
  });

  it('says submitted means server-received and approval is separate', () => {
    expect(WORK_STATUS.submitted.detail).toMatch(/received/i);
    expect(WORK_STATUS.submitted.detail).toMatch(/approval is separate/i);
    expect(WORK_STATUS.submitted.tone).not.toBe('success');
  });

  it('has no "earned" wording anywhere', () => {
    expect(ALL_WORK_LABELS.join(' ')).not.toMatch(/earned/);
  });
});

describe('workStateFromQueued', () => {
  it('a plain queued item is saved on this phone', () => {
    expect(workStateFromQueued(item(), NOW)).toBe('saved-on-phone');
  });

  it('an item that failed with a server error but is still auto-retrying stays on the phone', () => {
    expect(workStateFromQueued(item({ attempts: 2, lastStatus: 500 }), NOW)).toBe('saved-on-phone');
  });

  it('a live claim means it is being sent right now', () => {
    expect(workStateFromQueued(item({ claimedUntil: NOW + 5_000 }), NOW)).toBe('sending');
  });

  it('an expired claim is not "sending"', () => {
    expect(workStateFromQueued(item({ claimedUntil: NOW - 1 }), NOW)).toBe('saved-on-phone');
  });

  it('a set-aside item needs retry, even under a claim', () => {
    expect(workStateFromQueued(item({ failed: true, claimedUntil: NOW + 5_000 }), NOW)).toBe('needs-retry');
  });
});

describe('workStateFromQueue', () => {
  it('is null for an empty queue', () => {
    expect(workStateFromQueue([], NOW)).toBeNull();
  });

  it('reports the worst state across items', () => {
    const items = [item({ id: 'a' }), item({ id: 'b', claimedUntil: NOW + 1 }), item({ id: 'c', failed: true })];
    expect(workStateFromQueue(items, NOW)).toBe('needs-retry');
    expect(workStateFromQueue(items.slice(0, 2), NOW)).toBe('sending');
  });
});

describe('resolveWorkState', () => {
  it('offline/queued work is never shown as submitted, even if the server has an older filing', () => {
    const state = resolveWorkState({ queued: [item()], server: { submitted: true, claimStatus: 'APPROVED' }, now: NOW });
    expect(state).toBe('saved-on-phone');
  });

  it('server-received work is Submitted', () => {
    expect(resolveWorkState({ server: { submitted: true } })).toBe('submitted');
    expect(resolveWorkState({ server: { submitted: false, claimStatus: 'PENDING' } })).toBe('submitted');
  });

  it('approval and rejection are separate from submission', () => {
    expect(resolveWorkState({ server: { submitted: true, claimStatus: 'APPROVED' } })).toBe('approved');
    expect(resolveWorkState({ server: { submitted: true, claimStatus: 'REJECTED' } })).toBe('rejected');
  });

  it('paid only when the backend explicitly says paid', () => {
    expect(resolveWorkState({ server: { submitted: true, claimStatus: 'APPROVED', paid: true } })).toBe('paid');
    expect(resolveWorkState({ server: { submitted: true, claimStatus: 'APPROVED', paid: null } })).toBe('approved');
    expect(resolveWorkState({ server: { submitted: true, claimStatus: 'APPROVED' } })).toBe('approved');
  });

  it('nothing known → null (no invented state)', () => {
    expect(resolveWorkState({})).toBeNull();
    expect(resolveWorkState({ server: { submitted: false } })).toBeNull();
  });
});

describe('resolveEvidenceState', () => {
  it('uses the evidence vocabulary', () => {
    expect(EVIDENCE_STATUS['on-phone'].label).toBe('On this phone');
    expect(EVIDENCE_STATUS.uploading.label).toBe('Uploading');
    expect(EVIDENCE_STATUS.received.label).toBe('Received');
    expect(EVIDENCE_STATUS['needs-retry'].label).toBe('Needs retry');
  });

  it('a server url means received', () => {
    expect(resolveEvidenceState({ serverUrl: '/uploads/a.jpg', queued: item() })).toBe('received');
  });

  it('maps queued uploads to on-phone / uploading / needs-retry', () => {
    expect(resolveEvidenceState({ queued: item({ kind: 'mobile-photo' }), now: NOW })).toBe('on-phone');
    expect(resolveEvidenceState({ queued: item({ claimedUntil: NOW + 10 }), now: NOW })).toBe('uploading');
    expect(resolveEvidenceState({ queued: item({ failed: true }), now: NOW })).toBe('needs-retry');
    expect(resolveEvidenceState({ uploading: true })).toBe('uploading');
  });

  it('nothing known → null', () => {
    expect(resolveEvidenceState({})).toBeNull();
  });
});

describe('resolveVisitState', () => {
  it('a finished visit is not "job completed"', () => {
    expect(resolveVisitState({ jobStatus: 'IN_PROGRESS', completed: true })).toBe('visit-done');
    expect(VISIT_STATUS['visit-done'].label).toBe('Your visit is done');
    expect(VISIT_STATUS['visit-done'].label.toLowerCase()).not.toContain('job');
  });

  it('job completed only from the whole job status', () => {
    expect(resolveVisitState({ jobStatus: 'COMPLETED' })).toBe('job-completed');
    expect(resolveVisitState({ jobStatus: 'completed', completed: false })).toBe('job-completed');
    expect(resolveVisitState({ jobStatus: 'READY_RETURN', completed: true })).toBe('visit-done');
  });

  it('started / not started / unsuccessful', () => {
    expect(resolveVisitState({ started: true })).toBe('in-progress');
    expect(resolveVisitState({})).toBe('not-started');
    expect(resolveVisitState({ started: true, unsuccessful: true })).toBe('unsuccessful');
  });
});

describe('queueSummary', () => {
  const base = { online: true, pending: 0, failed: 0, storageError: false };

  it('all sent when online with nothing queued', () => {
    expect(queueSummary(base)).toMatchObject({ label: 'All sent', tone: 'success' });
  });

  it('counts waiting items and never calls them sent', () => {
    const w = queueSummary({ ...base, pending: 2 });
    expect(w.label).toBe('2 waiting to send');
    expect(w.label.toLowerCase()).not.toMatch(/sent|submitted/);
  });

  it('failures outrank waiting', () => {
    expect(queueSummary({ ...base, pending: 3, failed: 1 }).label).toBe('1 needs retry');
    expect(queueSummary({ ...base, pending: 3, failed: 2 }).label).toBe('2 need retry');
  });

  it('offline with nothing queued does not claim "all sent"', () => {
    expect(queueSummary({ ...base, online: false })).toMatchObject({ label: 'Offline', tone: 'neutral' });
  });

  it('an unreadable queue sends the user to Sync instead of guessing', () => {
    expect(queueSummary({ ...base, storageError: true }).label).toBe('Check Sync');
  });
});

describe('ACTION_EFFECT', () => {
  it('a visit action never claims to close the whole job', () => {
    expect(ACTION_EFFECT['visit-done']).toMatch(/only your visit/i);
    expect(ACTION_EFFECT['visit-done']).toMatch(/job stays open/i);
    for (const key of ['visit-done', 'collected', 'delivered', 'return', 'close-rental-collected'] as const) {
      expect(ACTION_EFFECT[key]).not.toMatch(/job (is )?(completed|closed)|completes the job/i);
    }
  });

  it('submitting the report is explicit about when the job closes', () => {
    expect(ACTION_EFFECT['submit-report']).toMatch(/unless other visits are still open/);
    expect(ACTION_EFFECT['submit-to-workshop']).toMatch(/Workshop/);
  });

  it('an offline create says it is on this phone, never created or submitted', () => {
    expect(ACTION_EFFECT['create-recovery-offline']).toMatch(/on this phone/);
    expect(ACTION_EFFECT['create-recovery-offline']).not.toMatch(/submitted/i);
  });
});

describe('resolveCaptureState (one photo category)', () => {
  it('a required category with nothing is "Required — missing", an optional one "Not taken"', () => {
    expect(resolveCaptureState({ required: true, received: 0, onPhone: 0 })).toBe('required-missing');
    expect(resolveCaptureState({ required: false, received: 0, onPhone: 0 })).toBe('not-taken');
    expect(CAPTURE_STATUS['required-missing'].label).toBe('Required — missing');
    expect(CAPTURE_STATUS['required-missing'].tone).toBe('danger');
  });

  it('captured on the phone is never "All received"', () => {
    expect(resolveCaptureState({ required: true, received: 2, onPhone: 1 })).toBe('on-phone');
    expect(CAPTURE_STATUS['on-phone'].label).toBe(EVIDENCE_STATUS['on-phone'].label);
  });

  it('all on the server is "All received"; stuck and in-flight win over received', () => {
    expect(resolveCaptureState({ required: true, received: 3, onPhone: 0 })).toBe('all-received');
    expect(resolveCaptureState({ required: false, received: 3, onPhone: 0, uploading: 1 })).toBe('uploading');
    expect(resolveCaptureState({ required: false, received: 3, onPhone: 1, needsRetry: 1 })).toBe('needs-retry');
  });
});

describe('receiptHeadline', () => {
  it('server-confirmed is "Submitted" — approval separate', () => {
    expect(receiptHeadline('submitted').label).toBe('Submitted');
    expect(receiptHeadline('submitted').detail).toMatch(/Approval is separate/);
  });

  it('queued work is "Saved on this phone — waiting to send", never submitted/completed', () => {
    const h = receiptHeadline('saved-on-phone');
    expect(h.label).toBe('Saved on this phone — waiting to send');
    for (const state of ['saved-on-phone', 'sending', 'needs-retry'] as const) {
      expect(receiptHeadline(state).label).not.toMatch(/submitted|completed/i);
    }
  });
});

describe('photoRecoveryHint', () => {
  it('on the phone: sends automatically (online vs offline)', () => {
    expect(photoRecoveryHint('on-phone', undefined, true)).toMatch(/sends automatically/);
    expect(photoRecoveryHint('on-phone', 0, false)).toMatch(/back online/);
  });

  it('refused file asks for a new photo; auth asks to sign in', () => {
    expect(photoRecoveryHint('needs-retry', 413, true)).toMatch(/refused this file/);
    expect(photoRecoveryHint('needs-retry', 401, true)).toMatch(/Sign in again/);
    expect(photoRecoveryHint('needs-retry', 0, true)).toMatch(/Retry now/);
    expect(photoRecoveryHint('uploading', undefined, true)).toMatch(/Uploading now/);
  });
});
