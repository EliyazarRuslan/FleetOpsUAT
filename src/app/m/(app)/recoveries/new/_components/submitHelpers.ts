import { MobileApiError } from '@/lib/mobile/client';
import { OVERTIME_PAIR_MESSAGE } from '@/lib/overtime';
import type { ReplacementDecision, ScopePair } from './types';

/** Matches the server's 404 VEHICLE_NOT_FOUND message exactly, so the
 *  offline pre-check and the online rejection read identically. */
export const VEHICLE_NOT_FOUND_MESSAGE = 'Vehicle not found in fleet master';

/** Shown offline when the fleet-plate cache has never been populated — every
 *  plate would otherwise look "not found", which blames the plate for a
 *  check that never actually ran. */
export const FLEET_LIST_NOT_DOWNLOADED_MESSAGE =
  'Fleet list not downloaded yet — open this screen once while online';

export interface OfflinePlateCheck {
  online: boolean;
  vehicleNumber: string;
  /** True once the fleet-plate cache has ever been populated (`plates.length > 0`). */
  hasCachedPlates: boolean;
  /** True when the plate is present in the cache. Ignored when `hasCachedPlates` is false. */
  plateKnown: boolean;
}

/**
 * Client-side plate check while offline — there's no server to validate
 * against, so two distinct cases need two distinct messages:
 *  - the fleet cache was never downloaded (fresh install, first offline use)
 *    → tell the runner to go online once, rather than accusing a plate that
 *    was never actually checked against anything;
 *  - the cache HAS data but doesn't recognise this plate → the same message
 *    the server would give online ({@link VEHICLE_NOT_FOUND_MESSAGE}).
 *
 * Returns `''` when nothing blocks submission (online, no plate entered
 * yet, or the plate is on the cached list).
 */
export function offlinePlateError(check: OfflinePlateCheck): string {
  if (check.online || !check.vehicleNumber.trim()) return '';
  if (!check.hasCachedPlates) return FLEET_LIST_NOT_DOWNLOADED_MESSAGE;
  return check.plateKnown ? '' : VEHICLE_NOT_FOUND_MESSAGE;
}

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
  /**
   * True when the phone is offline and the plate isn't on the cached fleet
   * list — there's no server to validate it against, so the client blocks
   * the submit itself rather than queueing a job for an unknown plate.
   */
  plateBlocked: boolean;
  isPending: boolean;
}

/**
 * Creation is offline-tolerant: a plate the cached fleet list already knows
 * about can be queued and created once back online (the server re-validates
 * on replay). An unrecognised plate while offline is blocked client-side
 * (see `plateBlocked`) since there's nothing to check it against yet.
 */
export function canSubmitRecovery(gate: SubmitGate): boolean {
  return (
    Boolean(gate.vehicleNumber.trim()) &&
    Boolean(gate.joinedScope) &&
    gate.replacement !== null &&
    !gate.otIncomplete &&
    !gate.plateBlocked &&
    !gate.isPending
  );
}

export const CREATE_NEEDS_PLATE = 'Enter the vehicle plate first.';
export const CREATE_NEEDS_SCOPE = 'Add at least one job scope in Situation.';
export const CREATE_NEEDS_REPLACEMENT = 'Answer "Replacement vehicle needed?" in Situation.';

/**
 * Why Create is unavailable right now — the first unmet rule of
 * {@link canSubmitRecovery}, in form order, as a sentence. Null when Create
 * is allowed (or only waiting on an in-flight create). `plateMessage` is the
 * offline plate check's own message.
 */
export function createBlockedReason(gate: SubmitGate, plateMessage: string): string | null {
  if (!gate.vehicleNumber.trim()) return CREATE_NEEDS_PLATE;
  if (gate.plateBlocked) return plateMessage;
  if (!gate.joinedScope) return CREATE_NEEDS_SCOPE;
  if (gate.replacement === null) return CREATE_NEEDS_REPLACEMENT;
  if (gate.otIncomplete) return OVERTIME_PAIR_MESSAGE;
  return null;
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
