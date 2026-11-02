// Damage assessment queries + mutations (spec 2026-10-26 §7). The server is
// the authority: every write sends the rowVersion the CCE saw, and a 409 means
// someone else changed the assessment (the drawer offers a reload).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssessmentDraft } from './draft';
import { saveBodyOf } from './draft';
import type { AssessListPage, AssessmentListFilter, AssessmentView } from './types';

export class AssessmentApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'AssessmentApiError';
    this.status = status;
    this.code = code;
  }
}

/** 409 = the row moved on (CONFLICT) or left an editable status (BAD_STATUS): reload. */
export const isConflict = (error: unknown): boolean => error instanceof AssessmentApiError && error.status === 409;

type Envelope<T> = { success?: boolean; data?: T; error?: string; code?: string };

async function request<T>(url: string, whatFailed: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as Envelope<T> | null;
    throw new AssessmentApiError(failed?.error ?? `${whatFailed} (${res.status})`, res.status, failed?.code ?? null);
  }
  const body = (await res.json()) as Envelope<T>;
  if (!body.success || body.data === undefined) throw new AssessmentApiError(body.error ?? whatFailed, res.status, body.code ?? null);
  return body.data;
}

export const postJson = <T>(url: string, body: unknown, whatFailed: string, method = 'POST'): Promise<T> =>
  request<T>(url, whatFailed, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const LIST_KEY = 'damage-assessments';
export const detailKey = (id: string | null) => ['damage-assessment', id] as const;
export const itemUrl = (id: string, action = '') => `/api/damage-assessments/${encodeURIComponent(id)}${action}`;

/** One page of the "To assess" / assessments list, with the badge counts. */
export function useAssessmentList(filter: AssessmentListFilter, page: number, enabled: boolean) {
  const qs = new URLSearchParams({ filter, ...(page > 1 ? { page: String(page) } : {}) }).toString();
  return useQuery({
    queryKey: [LIST_KEY, qs],
    queryFn: () => request<AssessListPage>(`/api/damage-assessments?${qs}`, "Couldn't load assessments"),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
    enabled,
  });
}

/**
 * One assessment. Not refetched on focus: the CCE may be mid-edit, and a new
 * rowVersion resets the draft. Writes put the server's answer in the cache.
 */
export function useAssessment(id: string | null) {
  return useQuery({
    queryKey: detailKey(id),
    queryFn: () => request<AssessmentView>(itemUrl(id!), "Couldn't load this assessment"),
    enabled: id !== null,
    refetchOnWindowFocus: false,
  });
}

/** POST { conditionId } — open (idempotent) the assessment for a check-in. */
export function useOpenAssessment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (conditionId: string) => postJson<AssessmentView>('/api/damage-assessments', { conditionId }, "Couldn't open the assessment"),
    onSuccess: (view) => {
      qc.setQueryData(detailKey(view.id), view);
      void qc.invalidateQueries({ queryKey: [LIST_KEY] });
    },
  });
}

/** Save / approve / send back / mark ready / reopen (NO_CHARGE → DRAFT) for one assessment. */
export function useAssessmentActions(id: string | null) {
  const qc = useQueryClient();
  const settle = (view: AssessmentView) => {
    qc.setQueryData(detailKey(view.id), view);
    void qc.invalidateQueries({ queryKey: [LIST_KEY] });
  };
  const target = () => {
    if (!id) throw new AssessmentApiError('No assessment open', 400, null);
    return id;
  };
  const save = useMutation({
    mutationFn: (args: { draft: AssessmentDraft; rowVersion: string }) =>
      postJson<AssessmentView>(itemUrl(target()), saveBodyOf(args.draft, args.rowVersion), "Couldn't save the assessment", 'PATCH'),
    onSuccess: settle,
  });
  const approve = useMutation({
    mutationFn: (rowVersion: string) => postJson<AssessmentView>(itemUrl(target(), '/approve'), { rowVersion }, "Couldn't approve"),
    onSuccess: settle,
  });
  const sendBack = useMutation({
    mutationFn: (args: { rowVersion: string; note: string }) =>
      postJson<AssessmentView>(itemUrl(target(), '/send-back'), args, "Couldn't send it back"),
    onSuccess: settle,
  });
  const ready = useMutation({
    mutationFn: (rowVersion: string) => postJson<AssessmentView>(itemUrl(target(), '/ready'), { rowVersion }, "Couldn't mark it ready"),
    onSuccess: settle,
  });
  const reopen = useMutation({
    mutationFn: (rowVersion: string) => postJson<AssessmentView>(itemUrl(target(), '/reopen'), { rowVersion }, "Couldn't reopen it"),
    onSuccess: settle,
  });
  return { save, approve, sendBack, ready, reopen };
}
