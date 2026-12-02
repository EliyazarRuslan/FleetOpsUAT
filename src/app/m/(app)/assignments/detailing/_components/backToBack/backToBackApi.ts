// The phone's calls for a Back-To-Back (server: /api/mobile/assignments/[id]/back-to-back).
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';
import type { BackToBackReasonCode } from '@/lib/backToBack/types';

export interface EligibleVehicle {
  plate: string;
  model: string | null;
  agreementNo: string | null;
}

export interface EligibleList {
  vehicles: EligibleVehicle[];
  /** Set when the list is empty ("No vehicle available for Back-To-Back"). */
  emptyMessage: string | null;
  /** Who A stays with, as the confirm will store it. Absent from an older server. */
  company?: string | null;
}

export interface BackToBackConfirmBody {
  plate: string;
  reason: BackToBackReasonCode;
  reasonText?: string;
  remark?: string;
  photoUrl?: string;
  clientRequestId: string;
  /** The Return press's major-job claim stamp (numberOfDetail, majorJobClaim when eligible). */
  numberOfDetail?: number;
  majorJobClaim?: string;
}

export interface BackToBackConfirmed {
  id: number;
  bJobId: string;
  /** B as the server stored it — on a replay, the plate of the first confirm. */
  actualVehicle?: string;
}

const base = (jobId: string) => `/api/mobile/assignments/${encodeURIComponent(jobId)}/back-to-back`;

export const eligibleQueryKey = (jobId: string) => ['mobile-back-to-back-eligible', jobId] as const;

export function fetchEligible(jobId: string, signal?: AbortSignal): Promise<EligibleList> {
  return mobileApi.get<EligibleList>(`${base(jobId)}/eligible`, signal);
}

export function postBackToBack(jobId: string, body: BackToBackConfirmBody): Promise<BackToBackConfirmed> {
  return mobileApi.post<BackToBackConfirmed>(base(jobId), body);
}

/** An expected failure: no signal, or the server said why. Anything else is logged where it is caught. */
export const isExpectedFailure = (err: unknown): boolean => isOfflineError(err) || err instanceof MobileApiError;

/** What to show for a failed call: no signal → "Back-To-Back needs signal"; a refusal → the server's words. Pure. */
export function backToBackErrorText(err: unknown, fallback: string): string {
  if (isOfflineError(err)) return BACK_TO_BACK_NEEDS_SIGNAL;
  if (err instanceof MobileApiError) return err.message;
  return fallback;
}

/** The eligible list for the picker's query; an unexpected failure is logged, then rethrown. */
export async function loadEligible(jobId: string, signal?: AbortSignal): Promise<EligibleList> {
  try {
    return await fetchEligible(jobId, signal);
  } catch (err) {
    if (!isExpectedFailure(err)) console.error('[back-to-back] eligible list failed', err);
    throw err;
  }
}
