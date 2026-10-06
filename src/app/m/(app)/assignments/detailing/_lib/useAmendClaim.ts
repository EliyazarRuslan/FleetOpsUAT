'use client';

import { useState } from 'react';
import { genId, MobileApiError } from '@/lib/mobile/client';
import { setFlash } from '@/lib/mobile/flash';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import type { DetailingCard } from '@/lib/mobile/types';
import type { AmendClaimPatch } from '../_components/AmendClaimSheet';

type EffectiveReport = NonNullable<DetailingCard['effectiveReport']>;

interface UseAmendClaimInput {
  assignmentId: string;
  /** This CCR's effective filed report for the open visit (null/absent = nothing to amend). */
  report: EffectiveReport | null | undefined;
  /** Form fields are locked (the completed view). */
  locked: boolean;
  /** The No. 1 SRT is reading the job (?review=1) — never offer the amendment. */
  reviewMode: boolean;
  /** Runs once the amendment is sent OR parked in the offline queue. */
  onAmended: () => void;
}

interface AmendResponse {
  reportId: string;
  current: { numberOfDetail: number };
}

export const AMEND_CONFLICT_MESSAGE = 'This report was already amended — reload and try again';

/**
 * "Amend claim" sheet state + submit for a filed detailing visit. Offline-safe:
 * a dead link parks the write in the queue (its uuid `clientReportId` dedupes
 * a replay); a live 409 means the report was already superseded elsewhere.
 */
export function useAmendClaim({ assignmentId, report: candidate, locked, reviewMode, onAmended }: UseAmendClaimInput) {
  // Only a filed, un-amended, non-failed visit on a locked (completed) form may
  // amend (failed visits are reviewed in the Timesheet instead).
  const report = locked && !reviewMode && candidate?.amendable ? candidate : null;
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openSheet = (): void => {
    setError(null);
    setOpen(true);
  };
  const close = (): void => {
    if (!submitting) setOpen(false);
  };

  async function submit(patch: AmendClaimPatch): Promise<void> {
    if (!report) return;
    setError(null);
    setSubmitting(true);
    try {
      const clientReportId = genId();
      const outcome = await submitOrQueue<AmendResponse>({
        id: `amend:${report.id}:${clientReportId}`,
        url: `/api/mobile/detailing-reports/${encodeURIComponent(report.id)}/amend`,
        body: { ...patch, clientReportId },
        kind: 'detailing-report-amend',
        conflictOn409: true,
        scope: `detailing:${assignmentId}`,
      });
      if (outcome.status === 'conflict') throw new MobileApiError(AMEND_CONFLICT_MESSAGE, 409);
      const change = `${report.numberOfDetail} → ${patch.numberOfDetail} details`;
      setFlash(
        outcome.status === 'queued'
          ? `Amendment saved offline · ${change} will sync`
          : `Claim updated · ${change}`,
        'info',
      );
      setOpen(false);
      onAmended();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Amendment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return { report, open, openSheet, close, submitting, error, submit };
}
