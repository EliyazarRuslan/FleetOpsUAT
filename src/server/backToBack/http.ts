// Shared HTTP answers for the Back-To-Back routes, so every route says
// "not set up" and "not allowed here" the same way.
import { NextResponse } from 'next/server';
import { BACK_TO_BACK_REFUSAL_MESSAGES, type BackToBackRefusal } from '@/lib/backToBack/scope';

export const BACK_TO_BACK_NOT_SET_UP = 'BACK_TO_BACK_NOT_SET_UP';

/** fc_back_to_back is missing: the feature is off on this environment. */
export function backToBackNotSetUpResponse(): NextResponse {
  return NextResponse.json(
    { success: false, code: BACK_TO_BACK_NOT_SET_UP, error: 'Back-To-Back is not set up yet.' },
    { status: 503 },
  );
}

/** Refusals that can never turn into a yes for this job and caller. */
const FORBIDDEN: ReadonlySet<BackToBackRefusal> = new Set<BackToBackRefusal>([
  'RENTAL_JOB',
  'BREAKDOWN_FORM_JOB',
  'NO_OPEN_VISIT',
]);

/** 403 for the job kind or a caller with no visit on it; 409 for a visit/job state. */
export function backToBackRefusalStatus(reason: BackToBackRefusal): 403 | 409 {
  return FORBIDDEN.has(reason) ? 403 : 409;
}

export function backToBackRefusalResponse(reason: BackToBackRefusal): NextResponse {
  return NextResponse.json(
    { success: false, code: reason, error: BACK_TO_BACK_REFUSAL_MESSAGES[reason] },
    { status: backToBackRefusalStatus(reason) },
  );
}
