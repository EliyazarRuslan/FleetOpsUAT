// Pre-open queries + mutations (spec 2026-11-02 §5–§6). The server is the
// authority: every write sends the check's rowVersion the user saw (the
// drawer's single concurrency token), and the fresh detail it answers with
// replaces the cached view. A 409 CONFLICT / BAD_STATUS means someone else
// moved the check on (the drawer offers a reload); SELF_VERIFY,
// WORKSHOP_ACTIVE and NOT_ON_REGISTER are 409s the user acts on instead.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActionPatchInput, AddActionInput, QcFailInput, WorkshopSendInput } from '@/lib/preopen/actionSchemas';
import type { PreopenStatusChoice } from '@/lib/preopen/vehicleStatus';
import type { PreopenCheckDetail } from '@/server/preopen/detail';
import type { PreopenListPage, PreopenListRow, UnloggedVoucher } from '@/server/preopen/list';
import type { WorkshopSent } from '@/server/preopen/workshop';
import type { PreopenListState } from './urlState';

export type { PreopenCheckDetail, PreopenListPage, PreopenListRow, UnloggedVoucher, WorkshopSent };

export class PreopenApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** The rest of the error body (e.g. `workshopJobId` on WORKSHOP_ACTIVE). */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(message: string, status: number, code: string | null, details: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = 'PreopenApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const RELOAD_CODES: ReadonlySet<string> = new Set(['CONFLICT', 'BAD_STATUS']);

/** 409 = the check moved on (CONFLICT) or left an editable status (BAD_STATUS): reload. */
export const isConflict = (error: unknown): boolean =>
  error instanceof PreopenApiError && error.status === 409 && (error.code === null || RELOAD_CODES.has(error.code));

/** Server code on a failed call (e.g. SELF_VERIFY, WORKSHOP_ACTIVE), or null. */
export const errorCode = (error: unknown): string | null => (error instanceof PreopenApiError ? error.code : null);

/** The vehicle's active workshop job offered by a WORKSHOP_ACTIVE answer ("Link to job <id>"), or null. */
export function activeWorkshopJobId(error: unknown): string | null {
  if (!(error instanceof PreopenApiError) || error.code !== 'WORKSHOP_ACTIVE') return null;
  const id = error.details.workshopJobId;
  return typeof id === 'string' && id ? id : null;
}

/**
 * The check's version after a WORKSHOP_ACTIVE raised past the server's claim
 * (a job opened meanwhile), or null when the drawer's own version still holds.
 */
export function activeWorkshopRowVersion(error: unknown): string | null {
  if (!(error instanceof PreopenApiError) || error.code !== 'WORKSHOP_ACTIVE') return null;
  const v = error.details.rowVersion;
  return typeof v === 'string' && v ? v : null;
}

type Envelope<T> = { success?: boolean; data?: T; error?: string; code?: string } & Record<string, unknown>;

const ENVELOPE_KEYS: ReadonlySet<string> = new Set(['success', 'data', 'error', 'code']);

function apiError<T>(body: Envelope<T> | null, fallback: string, status: number): PreopenApiError {
  const { error, code } = body ?? {};
  const details = Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => !ENVELOPE_KEYS.has(k)));
  return new PreopenApiError(typeof error === 'string' && error ? error : fallback, status, typeof code === 'string' ? code : null, details);
}

async function request<T>(url: string, whatFailed: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as Envelope<T> | null;
    throw apiError(failed, `${whatFailed} (${res.status})`, res.status);
  }
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!body?.success || body.data === undefined) throw apiError(body, whatFailed, res.status);
  return body.data;
}

const sendJson = <T>(url: string, body: unknown, whatFailed: string, method = 'POST'): Promise<T> =>
  request<T>(url, whatFailed, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const LIST_KEY = 'pre-open-checks';
export const detailKey = (id: string | null) => ['pre-open-check', id] as const;
export const itemUrl = (id: string, action = ''): string => `/api/pre-open/${encodeURIComponent(id)}${action}`;
export const pdfHref = (id: string): string => itemUrl(id, '/pdf');

/** GET /api/pre-open for a list state: status on the All tab only, page beyond the first. */
export function listUrl(s: PreopenListState): string {
  const p = new URLSearchParams({ tab: s.tab });
  if (s.tab === 'all' && s.status) p.set('status', s.status);
  if (s.q.trim()) p.set('q', s.q.trim());
  if (s.page > 1) p.set('page', String(s.page));
  return `/api/pre-open?${p.toString()}`;
}

/** One page of a queue, with the badge counts and the unlogged vouchers. */
export function useCheckList(s: PreopenListState, enabled = true) {
  const url = listUrl(s);
  return useQuery({
    queryKey: [LIST_KEY, url],
    queryFn: () => request<PreopenListPage>(url, "Couldn't load pre-open checks"),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
    enabled,
  });
}

/**
 * One check for the drawer. Not refetched on focus: the user may be mid-edit,
 * and the drawer remounts on a new rowVersion. Writes put the server's answer in the cache.
 */
export function useCheckDetail(id: string | null) {
  return useQuery({
    queryKey: detailKey(id),
    queryFn: () => request<PreopenCheckDetail>(itemUrl(id!), "Couldn't load this pre-open check"),
    enabled: id !== null,
    refetchOnWindowFocus: false,
  });
}

/** What every check write needs: the id and the rowVersion the user saw. */
export type CheckRef = Pick<PreopenCheckDetail, 'id' | 'rowVersion'>;

/** Put the fresh view in the cache and invalidate every queue (status and counts move). */
function useInvalidateWithView() {
  const qc = useQueryClient();
  return (view: PreopenCheckDetail) => {
    qc.setQueryData(detailKey(view.id), view);
    void qc.invalidateQueries({ queryKey: [LIST_KEY] });
  };
}

type WithoutVersion<T> = T extends unknown ? Omit<T, 'rowVersion'> : never;
export type ActionOpArgs = { actionId: string } & WithoutVersion<ActionPatchInput>;

/** Add a manual action, and one op (start / done / reopen-own / waive / verify / qc-reopen) on an action. */
export function useActionMutations(view: CheckRef) {
  const invalidateWithView = useInvalidateWithView();
  const add = useMutation({
    mutationFn: (a: Omit<AddActionInput, 'rowVersion'>) =>
      sendJson<PreopenCheckDetail>(itemUrl(view.id, '/actions'), { rowVersion: view.rowVersion, ...a }, "Couldn't add the action"),
    onSuccess: invalidateWithView,
  });
  const op = useMutation({
    mutationFn: ({ actionId, ...body }: ActionOpArgs) => sendJson<PreopenCheckDetail>(
      itemUrl(view.id, `/actions/${encodeURIComponent(actionId)}`), { rowVersion: view.rowVersion, ...body }, "Couldn't update the action", 'PATCH',
    ),
    onSuccess: invalidateWithView,
  });
  return { add, op };
}

/** QC sign-off (typed signature: the caller) and QC fail (note + actions back to prep). */
export function useQcMutations(view: CheckRef) {
  const invalidateWithView = useInvalidateWithView();
  const url = itemUrl(view.id, '/qc');
  const pass = useMutation({
    mutationFn: () => sendJson<PreopenCheckDetail>(url, { rowVersion: view.rowVersion, outcome: 'PASS' }, "Couldn't sign the QC off"),
    onSuccess: invalidateWithView,
  });
  const fail = useMutation({
    mutationFn: (a: Omit<QcFailInput, 'rowVersion' | 'outcome'>) =>
      sendJson<PreopenCheckDetail>(url, { rowVersion: view.rowVersion, outcome: 'FAIL', ...a }, "Couldn't record the QC fail"),
    onSuccess: invalidateWithView,
  });
  return { pass, fail };
}

export type WorkshopSendArgs = Pick<WorkshopSendInput, 'actionIds' | 'workshopName'> & {
  vendorId?: string;
  linkJobId?: string;
  /** Overrides the drawer's version: the one a raced WORKSHOP_ACTIVE answered with. */
  rowVersion?: string;
};

/** Send picked actions to a workshop job (or link them to the vehicle's active job). */
export function useWorkshopSend(view: CheckRef) {
  const invalidateWithView = useInvalidateWithView();
  return useMutation({
    mutationFn: (a: WorkshopSendArgs) => sendJson<WorkshopSent>(itemUrl(view.id, '/workshop'), {
      rowVersion: a.rowVersion ?? view.rowVersion,
      actionIds: a.actionIds,
      workshopName: a.workshopName.trim(),
      ...(a.vendorId?.trim() ? { vendorId: a.vendorId.trim() } : {}),
      ...(a.linkJobId?.trim() ? { linkJobId: a.linkJobId.trim() } : {}),
    }, "Couldn't send to the workshop"),
    onSuccess: (out) => invalidateWithView(out.check),
  });
}

/** Confirm the availability-register suggestion (Pending QC / Available) for the check's plate. */
export function useVehicleStatusConfirm(view: CheckRef) {
  const invalidateWithView = useInvalidateWithView();
  return useMutation({
    mutationFn: (status: PreopenStatusChoice) =>
      sendJson<PreopenCheckDetail>(itemUrl(view.id, '/vehicle-status'), { rowVersion: view.rowVersion, status }, "Couldn't update the vehicle status"),
    onSuccess: invalidateWithView,
  });
}

export interface LoggedVoucher { created: boolean; checkId: string; ref?: string }

/** "Log it": create the check from a signed pre-open voucher that has none (idempotent). */
export function useLogVoucher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (voucherId: number) => sendJson<LoggedVoucher>('/api/pre-open', { voucherId }, "Couldn't log the pre-open check"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [LIST_KEY] });
    },
  });
}
