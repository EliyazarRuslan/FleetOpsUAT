/**
 * Browser side of /api/accidents/incidents (spec 2026-10-23 §5). Every call
 * throws an IncidentApiError carrying the server's message and code, so the
 * drawer can show "Cannot move a case from TOWED to QC" as written.
 */
import type { IncidentListResponse } from '@/lib/accidents/incidentList';
import type { IncidentDetailDto, StaffStatementDto } from '@/lib/accidents/web/types';

export const INCIDENTS_BASE = '/api/accidents/incidents';

export class IncidentApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly issues: Array<{ path: string; message: string }>;

  constructor(status: number, message: string, code: string | null, issues: Array<{ path: string; message: string }> = []) {
    super(message);
    this.name = 'IncidentApiError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

interface Envelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  code?: string;
  issues?: Array<{ path: string; message: string }>;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${INCIDENTS_BASE}${path}`, { cache: 'no-store', ...init });
  if (!res.ok) {
    const failed: Envelope<T> = await res.json().catch(() => ({}));
    throw new IncidentApiError(res.status, failed.error ?? `Request failed (${res.status})`, failed.code ?? null, failed.issues ?? []);
  }
  const body: Envelope<T> = await res.json().catch(() => ({}));
  if (!body.success) throw new IncidentApiError(res.status, body.error ?? 'Unexpected response', body.code ?? null);
  return body.data as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const caseUrl = (caseId: string) => `/${encodeURIComponent(caseId)}`;
export const statementUrl = (caseId: string, reportId: string) => `${caseUrl(caseId)}/statements/${encodeURIComponent(reportId)}`;

/** Same-origin links for <a>/<img> (the session cookie authorises them). */
export const fileHref = {
  caseAttachment: (caseId: string, id: string) => `${INCIDENTS_BASE}${caseUrl(caseId)}/attachments/${encodeURIComponent(id)}`,
  statementFile: (caseId: string, reportId: string, id: string) => `${INCIDENTS_BASE}${statementUrl(caseId, reportId)}/files/${encodeURIComponent(id)}`,
  sketch: (caseId: string, reportId: string) => `${INCIDENTS_BASE}${statementUrl(caseId, reportId)}/sketch`,
  /** The masked PDF (NRICs as S****567A). */
  pdf: (caseId: string, reportId: string) => `${INCIDENTS_BASE}${statementUrl(caseId, reportId)}/pdf`,
  /** The insurer copy with clear NRICs — reveal-nric only, every open audited. */
  fullPdf: (caseId: string, reportId: string) => `${INCIDENTS_BASE}${statementUrl(caseId, reportId)}/pdf?variant=full`,
};

export const incidentApi = {
  list: (query: URLSearchParams) => call<IncidentListResponse>(`?${query}`),
  create: (body: Record<string, string>) => call<{ id: string; incidentNo: string }>('', jsonInit('POST', body)),
  detail: (caseId: string) => call<IncidentDetailDto>(caseUrl(caseId)),
  patch: (caseId: string, changes: Record<string, string>) => call<{ id: string; changed: string[] }>(caseUrl(caseId), jsonInit('PATCH', changes)),
  setStatus: (caseId: string, to: string, note?: string) => call<{ status: string }>(`${caseUrl(caseId)}/status`, jsonInit('POST', { to, ...(note ? { note } : {}) })),
  addCost: (caseId: string, line: Record<string, string>) => call<{ id: string }>(`${caseUrl(caseId)}/costs`, jsonInit('POST', line)),
  updateCost: (caseId: string, costId: string, patch: Record<string, string>) =>
    call<{ id: string }>(`${caseUrl(caseId)}/costs/${encodeURIComponent(costId)}`, jsonInit('PATCH', patch)),
  deleteCost: (caseId: string, costId: string) => call<{ id: string }>(`${caseUrl(caseId)}/costs/${encodeURIComponent(costId)}`, { method: 'DELETE' }),
  uploadCaseFile: (caseId: string, form: FormData) => call<{ id: string }>(`${caseUrl(caseId)}/attachments`, { method: 'POST', body: form }),
  addVideoLink: (caseId: string, linkUrl: string) => call<{ id: string }>(`${caseUrl(caseId)}/attachments`, jsonInit('POST', { kind: 'VIDEO_LINK', linkUrl })),
  removeCaseFile: (caseId: string, id: string) => call<{ id: string }>(`${caseUrl(caseId)}/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  startStatement: (caseId: string) => call<{ id: string; caseId: string }>(`${caseUrl(caseId)}/statements`, jsonInit('POST', {})),
  statement: (caseId: string, reportId: string) => call<StaffStatementDto>(statementUrl(caseId, reportId)),
  autosave: (caseId: string, reportId: string, form: Record<string, unknown>, expectedRevision?: number) =>
    call<{ id: string; revision: number }>(statementUrl(caseId, reportId), jsonInit('PATCH', { form, ...(expectedRevision ? { expectedRevision } : {}) })),
  uploadSketch: (caseId: string, reportId: string, form: FormData) => call<{ revision: number }>(`${statementUrl(caseId, reportId)}/sketch`, { method: 'POST', body: form }),
  uploadStatementFile: (caseId: string, reportId: string, form: FormData) => call<{ id: string }>(`${statementUrl(caseId, reportId)}/files`, { method: 'POST', body: form }),
  removeStatementFile: (caseId: string, reportId: string, id: string) =>
    call<{ id: string }>(`${statementUrl(caseId, reportId)}/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sign: (caseId: string, reportId: string, form: FormData) => call<{ signedAt: string; pdfReady: boolean }>(`${statementUrl(caseId, reportId)}/sign`, { method: 'POST', body: form }),
  makePdf: (caseId: string, reportId: string) => call<{ ready: boolean }>(`${statementUrl(caseId, reportId)}/pdf`, { method: 'POST' }),
  voidStatement: (caseId: string, reportId: string, reason: string) => call<{ status: string }>(`${statementUrl(caseId, reportId)}/void`, jsonInit('POST', { reason })),
  reveal: (caseId: string, reportId: string, target: { who: string; id?: string }, reason: string) =>
    call<{ nric: string }>(`${statementUrl(caseId, reportId)}/reveal`, jsonInit('POST', { target, reason })),
  email: (caseId: string, reportId: string, to: string[], note?: string, full = false) =>
    call<{ sentTo: string[] }>(`${statementUrl(caseId, reportId)}/email`, jsonInit('POST', { to, ...(note ? { note } : {}), ...(full ? { variant: 'FULL' } : {}) })),
};

export const incidentKeys = {
  all: ['accident-incidents'] as const,
  list: (query: string) => ['accident-incidents', 'list', query] as const,
  detail: (caseId: string) => ['accident-incidents', 'detail', caseId] as const,
  statement: (caseId: string, reportId: string) => ['accident-incidents', 'statement', caseId, reportId] as const,
};

/** Office SAS editor page for one statement. */
export const statementEditorHref = (caseId: string, reportId: string) =>
  `/accidents/incidents/${encodeURIComponent(caseId)}/statements/${encodeURIComponent(reportId)}`;
