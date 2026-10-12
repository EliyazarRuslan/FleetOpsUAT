// One status per recovery case. A case carries three separate signals —
// the case record (breakdown_cases.status: OPEN / RESOLVED / CANCELLED),
// the field lifecycle (recovery_status: DISPATCHED / ONSITE / RECOVERED /
// CANCELLED) and the SRT pool holder — plus, for replicated cases, the
// planner job it came from. Rendering them side by side produced rows like
// "Unclaimed · CANCELLED · RESOLVED"; every surface reads caseStatus instead.

import type { SemanticTone } from '@/components/ui/statusTones';
import type { BreakdownCase } from './types';

export type CaseStatus = 'UNCLAIMED' | 'DISPATCHED' | 'ONSITE' | 'RECOVERED' | 'RESOLVED' | 'CANCELLED';

const STATUS_META: Record<CaseStatus, { label: string; tone: SemanticTone }> = {
  UNCLAIMED: { label: 'Unclaimed', tone: 'warning' },
  DISPATCHED: { label: 'Dispatched', tone: 'neutral' },
  ONSITE: { label: 'On site', tone: 'info' },
  RECOVERED: { label: 'Recovered', tone: 'success' },
  RESOLVED: { label: 'Resolved', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

/** Every status a case can show, in lifecycle order. */
export const CASE_STATUSES = Object.keys(STATUS_META) as CaseStatus[];

type StatusInput = Pick<BreakdownCase, 'status' | 'recoveryStatus' | 'holderName'> & {
  sourceJob?: Pick<NonNullable<BreakdownCase['sourceJob']>, 'status'> | null;
};

const upper = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();

/**
 * Precedence (first match wins):
 * 1. Cancelled — the case, its field recovery or its planner job was cancelled.
 * 2. Resolved — the case was closed, or its planner job completed (the mobile
 *    completion path does not close the case record, see caseRecordNeedsClosing).
 * 3. Recovered / On site — the field lifecycle, even once the dispatch ended.
 * 4. Dispatched — an SRT holds it; otherwise Unclaimed.
 */
export function caseStatus(c: StatusInput): CaseStatus {
  const record = upper(c.status);
  const field = upper(c.recoveryStatus);
  const job = upper(c.sourceJob?.status);
  if (record === 'CANCELLED' || field === 'CANCELLED' || job === 'CANCELLED') return 'CANCELLED';
  if (record === 'RESOLVED' || job === 'COMPLETED') return 'RESOLVED';
  if (field === 'RECOVERED' || field === 'ONSITE') return field;
  return c.holderName?.trim() ? 'DISPATCHED' : 'UNCLAIMED';
}

export function caseStatusMeta(status: CaseStatus): { label: string; tone: SemanticTone } {
  return STATUS_META[status];
}

/** Resolved and Cancelled are closed; everything else is still being worked. */
export function isOpenCaseStatus(status: CaseStatus): boolean {
  return status !== 'RESOLVED' && status !== 'CANCELLED';
}

/** Shows as closed, but the case record itself is still OPEN (its job
 *  completed or was cancelled elsewhere) — offer Close so the record and the
 *  vehicle status catch up. */
export function caseRecordNeedsClosing(c: StatusInput): boolean {
  return upper(c.status) === 'OPEN' && !isOpenCaseStatus(caseStatus(c));
}

/** Status filter: every status, open and closed. */
export const CASE_STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...CASE_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label })),
];
