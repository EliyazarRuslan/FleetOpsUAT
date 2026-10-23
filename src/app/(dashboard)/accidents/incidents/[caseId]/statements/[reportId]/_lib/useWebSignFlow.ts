'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Issue } from '@/lib/accidents/mobile/steps';
import { incidentApi, incidentKeys } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import type { SignFlow, SignOutcome } from '@/app/m/(app)/accidents/_components/useSignFlow';
import { signFailure, signFormData } from './editorModel';
import type { WebDraft } from './useWebDraft';

export interface WebSignFlow extends SignFlow {
  /** Field issues the server reported on the last attempt. */
  issues: Issue[];
  /** null until signed here; false when the PDF still has to be made. */
  pdfReady: boolean | null;
  makePdf: () => Promise<void>;
  pdfBusy: boolean;
  pdfError: string;
}

function usePdfMaker(caseId: string, reportId: string) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function make() {
    setBusy(true);
    setError('');
    try {
      setReady((await incidentApi.makePdf(caseId, reportId)).ready);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the PDF.");
    } finally {
      setBusy(false);
    }
  }
  return { ready, setReady, busy, error, make };
}

/**
 * Office signing: save the latest edits first (so a typed NRIC reaches the
 * server), then POST the pad PNGs. The witness is the signed-in user (server side).
 */
export function useWebSignFlow(caseId: string, reportId: string, draft: Pick<WebDraft, 'flush'>): WebSignFlow {
  const queryClient = useQueryClient();
  const pdf = usePdfMaker(caseId, reportId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [outcome, setOutcome] = useState<SignOutcome | null>(null);

  async function sign(driver: Blob, policyholder: Blob | null) {
    setBusy(true);
    setError('');
    try {
      if (!(await draft.flush())) throw new Error("The latest changes couldn't be saved — fix that, then sign again.");
      const out = await incidentApi.sign(caseId, reportId, signFormData(driver, policyholder));
      setIssues([]);
      pdf.setReady(out.pdfReady);
      setOutcome('signed');
      void queryClient.invalidateQueries({ queryKey: incidentKeys.all });
    } catch (e) {
      const failure = signFailure(e);
      setError(failure.message);
      setIssues(failure.issues);
    } finally {
      setBusy(false);
    }
  }

  return {
    busy, error, outcome, sign, issues,
    pdfReady: pdf.ready, makePdf: pdf.make, pdfBusy: pdf.busy, pdfError: pdf.error,
  };
}
