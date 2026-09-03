import { MobileApiError } from '@/lib/mobile/client';
import type { ReplacementDecision, ScopePair } from './types';

/** Visit pairs with blank rows dropped, plus the joined scope string. */
export function cleanScopePairs(pairs: ScopePair[]): { cleanPairs: ScopePair[]; joinedScope: string } {
  const cleanPairs = pairs.flatMap((p) => {
    const workshop = p.workshop.trim();
    const scope = p.scope.trim();
    return workshop || scope ? [{ workshop, scope }] : [];
  });
  const joinedScope = cleanPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ');
  return { cleanPairs, joinedScope };
}

export interface SubmitGate {
  vehicleNumber: string;
  joinedScope: string;
  replacement: ReplacementDecision | null;
  otIncomplete: boolean;
  online: boolean;
  isPending: boolean;
}

/** Creation is online-only: the server must validate the plate live. */
export function canSubmitRecovery(gate: SubmitGate): boolean {
  return (
    Boolean(gate.vehicleNumber.trim()) &&
    Boolean(gate.joinedScope) &&
    gate.replacement !== null &&
    !gate.otIncomplete &&
    gate.online &&
    !gate.isPending
  );
}

/** Yes/No radio value for the tri-state replacement decision. */
export function replacementToYesNo(replacement: ReplacementDecision | null): boolean | null {
  if (replacement === null) return null;
  return replacement === 'NEEDED';
}

/**
 * A rejected plate (404) belongs beside the plate field; everything else
 * (duplicate job, auth, server) surfaces next to the submit button.
 */
export function splitRecoveryError(error: Error | null): { vehicleError: string; submitError: string } {
  const apiError = error instanceof MobileApiError ? error : null;
  if (apiError?.status === 404) return { vehicleError: apiError.message, submitError: '' };
  if (!error) return { vehicleError: '', submitError: '' };
  return {
    vehicleError: '',
    submitError: apiError?.message ?? 'Could not create the job. Please try again.',
  };
}
