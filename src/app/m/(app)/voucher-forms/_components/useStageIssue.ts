'use client';

import { useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { stageLabel } from '@/lib/vehicleVouchers/stages';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { openVoucherPdf } from './openPdf';
import type { VoucherSyncState } from './useVoucherSync';

/** What the sheet shows after a signature. */
export interface StageIssued {
  stageLabel: string;
  final: boolean;
  queued: boolean;
}

/** The part of a signature slot entry the issue needs. */
export interface SignedSlot {
  sectionKey: string;
  sectionTitle: string;
  slot: { key: string };
}

export const COPY_SYNCING_MESSAGE = 'Signed — will sync. You can send the customer copy once it has synced.';
export const COPY_BEHIND_MESSAGE = 'The PDF is behind the latest signature — tap Issue PDF, then send.';
const ISSUE_AFTER_SIGN_FAILED = 'The signature is saved, but the PDF could not be issued. Tap Issue PDF to try again.';

/** A server refusal in its own words; anything else logged and said plainly. */
function failure(err: unknown, fallback: string): string {
  if (err instanceof MobileApiError) return err.message;
  console.error('[voucher-forms] issue failed', err);
  return fallback;
}

interface Options {
  form: VehicleVoucherForm | undefined;
  template: VoucherTemplate | null;
  sync: VoucherSyncState;
}

/**
 * After-sign orchestration for the editor: sign, then issue the PDF for the
 * stages signed so far (queued behind the sign when it was queued) and open
 * the sheet. A sign refusal throws to the signature card; an issue refusal
 * keeps the signature, shows the server's words and offers "Issue PDF".
 */
export function useStageIssue({ form, template, sync }: Options) {
  const [issued, setIssued] = useState<StageIssued | null>(null);
  const [error, setError] = useState('');
  const [issueFailed, setIssueFailed] = useState(false);
  const [issuing, setIssuing] = useState(false);

  const labelOf = (entry: SignedSlot): string => {
    const section = template?.sections.find((s) => s.key === entry.sectionKey);
    return template && section ? stageLabel(template, section) : entry.sectionTitle;
  };

  async function sign(entry: SignedSlot, name: string, blob: Blob): Promise<void> {
    await sync.confirmSignature(entry.slot.key, name, blob);
    setError('');
    try {
      const result = await sync.issueAfterSign([entry.slot.key]);
      setIssueFailed(false);
      setIssued({ stageLabel: labelOf(entry), final: result.final, queued: result.status === 'queued' });
    } catch (err) {
      setIssueFailed(true);
      setError(failure(err, ISSUE_AFTER_SIGN_FAILED));
    }
  }

  async function issueNow(): Promise<void> {
    setIssuing(true);
    setError('');
    try {
      await sync.generate();
      setIssueFailed(false);
    } catch (err) {
      setIssueFailed(true);
      setError(failure(err, 'Could not issue the PDF.'));
    } finally {
      setIssuing(false);
    }
  }

  function viewPdf(voucherId: number): void {
    setError('');
    openVoucherPdf(voucherId).catch((err: unknown) => setError(failure(err, 'Could not open the PDF.')));
  }

  const draft = form?.status === 'DRAFT';
  const syncing = sync.pendingSlots.size > 0 || sync.generateQueued;
  const behind = issueFailed || sync.generateFailed;
  const unissued = (form?.signatures.length ?? 0) > 0 && !form?.pdfUrl;
  const copyHold = !draft ? null : syncing ? COPY_SYNCING_MESSAGE : behind ? COPY_BEHIND_MESSAGE : null;

  return {
    issued,
    dismiss: () => setIssued(null),
    error,
    issuing,
    /** Footer "Issue PDF": signatures the PDF does not show yet, and nothing still syncing. */
    needsIssue: draft && !syncing && (behind || unissued),
    /** Why the customer copy can't go out right now (else null). */
    copyHold,
    sign,
    issueNow,
    viewPdf,
  };
}
