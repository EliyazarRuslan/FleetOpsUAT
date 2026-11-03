'use client';

import { useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { generatePdf, signStatement } from '@/lib/accidents/mobile/sync';
import type { AccidentDraft } from './useAccidentDraft';

export type SignOutcome = 'signed' | 'queued';

export interface SignFlow {
  busy: boolean;
  error: string;
  outcome: SignOutcome | null;
  sign: (driver: Blob, policyholder: Blob | null) => Promise<void>;
}

function signError(error: unknown): string {
  if (error instanceof MobileApiError && error.status === 400) return `${error.message} — check the steps marked above.`;
  return error instanceof Error ? error.message : 'Could not sign the statement.';
}

/**
 * Review → sign → PDF. The latest edits are saved first (live, so typed NRICs
 * reach the server); a sign queues only when no NRIC is left on the phone.
 */
export function useSignFlow(statementRef: string, draft: AccidentDraft): SignFlow {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<SignOutcome | null>(null);

  async function sign(driver: Blob, policyholder: Blob | null) {
    setBusy(true);
    setError('');
    try {
      const saved = await draft.flush();
      if (!saved.ok) throw new Error(draft.save.message || 'The statement could not be saved — check it and try again.');
      const facts = { createQueued: draft.facts.createQueued, draftQueued: saved.queued || draft.facts.draftQueued };
      const out = await signStatement(statementRef, { driver, policyholder, nricPending: saved.nricPending, facts });
      setOutcome(out.status);
      // The statement is signed either way; the done screen can retry a PDF that failed here.
      await generatePdf(statementRef, out.status === 'queued').catch((e: unknown) => console.error('[accident sign] PDF not made yet:', e));
    } catch (e) {
      setError(signError(e));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, outcome, sign };
}
