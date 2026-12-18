import { describe, expect, it } from 'vitest';
import { DELIVERED_WARNING, uploadNotices } from './uploadJobAttachments';

describe('uploadNotices', () => {
  it('reports a plain upload', () => {
    expect(uploadNotices({ success: true, data: { added: 2 } }, 2)).toEqual({
      added: 2, signingStarted: false, notices: [{ tone: 'success', message: 'Uploaded 2 attachments' }],
    });
  });

  it('asks for the signature box once signing starts', () => {
    const outcome = uploadNotices({ success: true, data: { added: 1 }, signing: { id: 's1', status: 'placing' } }, 1);
    expect(outcome.signingStarted).toBe(true);
    expect(outcome.signingId).toBe('s1');
    expect(outcome.notices).toEqual([
      { tone: 'success', message: 'Uploaded 1 attachment. Place the signature box to send it to the CCR phone.' },
    ]);
  });

  it('adds the handover warning only when signing started', () => {
    const outcome = uploadNotices({
      success: true, data: { added: 1 }, signing: { id: 's1', status: 'placing' }, warning: 'LEG_ALREADY_DELIVERED',
    }, 1);
    expect(outcome.notices[1]).toEqual({ tone: 'warning', message: DELIVERED_WARNING });
  });

  it('keeps the upload success and warns when signing could not start', () => {
    const outcome = uploadNotices({
      success: true, data: { added: 1 },
      signing: { error: { code: 'AGREEMENT_SIGN_ACTIVE_EXISTS', message: 'This job already has an active signing.' } },
    }, 1);
    expect(outcome).toEqual({
      added: 1, signingStarted: false, notices: [
        { tone: 'success', message: 'Uploaded 1 attachment' },
        { tone: 'warning', message: 'Signing not started: This job already has an active signing.' },
      ],
    });
  });

  it('never shows the handover warning without a started signing', () => {
    expect(uploadNotices({ success: true, data: { added: 1 }, warning: 'LEG_ALREADY_DELIVERED' }, 1).notices)
      .toEqual([{ tone: 'success', message: 'Uploaded 1 attachment' }]);
  });
});
