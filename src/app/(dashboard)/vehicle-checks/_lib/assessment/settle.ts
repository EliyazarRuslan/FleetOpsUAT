// Settle step of the assessment drawer (spec 2026-10-26 §7): sign, send to
// the customer, outcome, vehicle status and workshop start. Every write sends
// the rowVersion the CCE saw; the server answer replaces the cached view.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { Outcome, VehicleStatusChoice } from '@/lib/damageBilling/settlement';
import { WORKSHOP_VENDORS_KEY, fetchWorkshopVendors } from '../../../workshop/_components/vendor-not-set/vendorNotSet';
import { AssessmentApiError, LIST_KEY, detailKey, itemUrl, postJson } from './api';
import type { AssessmentView } from './types';

const email = z.email().max(254);

/** "a@x.sg, b@y.sg" (commas, semicolons, spaces or new lines) → valid addresses + the ones that are not. */
export function parseEmails(text: string): { emails: string[]; invalid: string[] } {
  const parts = [...new Set(text.split(/[\s,;]+/).map((p) => p.trim().toLowerCase()).filter(Boolean))];
  return { emails: parts.filter((p) => email.safeParse(p).success), invalid: parts.filter((p) => !email.safeParse(p).success) };
}

export interface SendDraft { to: string; cc: string; message: string }

/** Field errors for the send dialog, or null when it can go (1–5 to, 0–5 cc, message ≤ 2000). */
export function sendDraftErrors(d: SendDraft): { to?: string; cc?: string; message?: string } | null {
  const to = parseEmails(d.to);
  const cc = parseEmails(d.cc);
  const errors = {
    ...(to.invalid.length ? { to: `Not an email: ${to.invalid[0]}` } : to.emails.length === 0 ? { to: 'Add at least one recipient' } : to.emails.length > 5 ? { to: 'Up to 5 recipients' } : {}),
    ...(cc.invalid.length ? { cc: `Not an email: ${cc.invalid[0]}` } : cc.emails.length > 5 ? { cc: 'Up to 5 cc' } : {}),
    ...(d.message.length > 2000 ? { message: 'Message too long' } : {}),
  };
  return Object.keys(errors).length ? errors : null;
}

export interface WorkshopStarted {
  assessment: AssessmentView;
  workshopJobId: string;
  vendor: { ok: true } | { ok: false; error: string } | null;
}

/** Sign / send / outcome / vehicle status / workshop for one assessment. */
export function useSettleActions(view: Pick<AssessmentView, 'id' | 'rowVersion'>) {
  const qc = useQueryClient();
  const settle = (next: AssessmentView) => {
    qc.setQueryData(detailKey(next.id), next);
    void qc.invalidateQueries({ queryKey: [LIST_KEY] });
  };
  const post = <T>(action: string, body: Record<string, unknown>, whatFailed: string) =>
    postJson<T>(itemUrl(view.id, action), { rowVersion: view.rowVersion, ...body }, whatFailed);
  const sign = useMutation({ mutationFn: () => post<AssessmentView>('/sign', {}, "Couldn't sign the settlement"), onSuccess: settle });
  const send = useMutation({
    mutationFn: (d: SendDraft) => post<AssessmentView>('/send', {
      to: parseEmails(d.to).emails, cc: parseEmails(d.cc).emails, ...(d.message.trim() ? { message: d.message.trim() } : {}),
    }, "Couldn't send the settlement"),
    onSuccess: settle,
  });
  const outcome = useMutation({
    mutationFn: (a: { outcome: Outcome; note: string }) => post<AssessmentView>('/outcome', a, "Couldn't record the outcome"),
    onSuccess: settle,
  });
  const vehicleStatus = useMutation({
    mutationFn: (status: VehicleStatusChoice) => post<AssessmentView>('/vehicle-status', { status }, "Couldn't update the vehicle status"),
    onSuccess: settle,
  });
  const workshop = useMutation({
    mutationFn: (a: { workshopName: string; vendorId: string }) =>
      post<WorkshopStarted>('/workshop', { workshopName: a.workshopName.trim(), ...(a.vendorId ? { vendorId: a.vendorId } : {}) }, "Couldn't start the workshop job"),
    onSuccess: (out) => settle(out.assessment),
  });
  return { sign, send, outcome, vehicleStatus, workshop };
}

/** Active workshop vendors — the same query as Workshop → Vendor not set. */
export function useWorkshopVendors(enabled: boolean) {
  return useQuery({
    queryKey: WORKSHOP_VENDORS_KEY,
    queryFn: fetchWorkshopVendors,
    enabled,
    staleTime: 5 * 60_000,
  });
}

export const pdfHref = (id: string): string => itemUrl(id, '/pdf');

/** Server code on a failed settle write (e.g. WORKSHOP_ACTIVE), or null. */
export const errorCode = (error: unknown): string | null => (error instanceof AssessmentApiError ? error.code : null);
