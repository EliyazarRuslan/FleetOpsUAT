import { cleanScopePairs, type ScopePairDraft } from './createJobForm';
import { throwIfHoldConflict } from '@/lib/accidents/holdClient';
import { throwIfPreOpenRequired } from '@/lib/preopen/holdClient';
import type { PreopenState } from '@/lib/preopen/guard';

/** POST body: the form plus the workshop/scope pairs and their legacy mirrors. */
export function buildPayload(form: Record<string, string>, pairs: ScopePairDraft[], jobPic: string, date: string) {
  const cleanPairs = cleanScopePairs(pairs);
  return {
    ...form,
    ...(jobPic ? { jobPic } : {}),
    workshopScopes: JSON.stringify(cleanPairs),
    jobScope: cleanPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · '),
    // A hand-typed Send to Workshop wins over the pairs mirror.
    sendToWorkshop: form.sendToWorkshop?.trim()
      ? form.sendToWorkshop
      : cleanPairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · '),
    // form.date wins; the board date is the fallback for older call sites.
    date: form.date || date,
  };
}

/** The plate and date a job was saved under. */
export interface SavedJobKey {
  vehicleNumber: string;
  date: string;
}

/** What POST /api/detailing reports for a created job. */
export interface PostJobResult {
  id: string;
  effectiveSlot: string;
  movedToWaitlist: boolean;
  /** Set only when the job went ahead without a pre-open QC sign-off (warn mode). */
  preOpenWarning: PreopenState | null;
}

/** Creates one Command Center job exactly as the Add job form does. Throws the server's error text. */
export async function postJob(payload: Record<string, unknown>): Promise<PostJobResult> {
  const res = await fetch('/api/detailing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throwIfHoldConflict(res, d);
    throwIfPreOpenRequired(res, d);
    throw new Error((d as { error?: string }).error || 'Failed to add the job');
  }
  const ok = (await res.json().catch(() => ({}))) as {
    data?: { id?: string; effectiveSlot?: string; movedToWaitlist?: boolean };
    preOpenWarning?: PreopenState;
  };
  return {
    id: ok.data?.id ?? '',
    effectiveSlot: ok.data?.effectiveSlot ?? String(payload.timeSlot ?? ''),
    movedToWaitlist: ok.data?.movedToWaitlist === true,
    preOpenWarning: ok.preOpenWarning ?? null,
  };
}
