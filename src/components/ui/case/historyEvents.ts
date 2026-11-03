import type { SemanticTone } from '@/components/ui/statusTones';

/**
 * One row of a case's History / Journey timeline. Every case type maps its
 * own event shape into this (see the adapters below) so CaseHistory renders
 * recovery, completed, accident and workshop timelines the same way.
 */
export interface CaseHistoryEvent {
  id: string;
  /** ISO timestamp; null when the source did not record one. */
  at: string | null;
  title: string;
  detail?: string | null;
  actor?: string | null;
  tone: SemanticTone;
}

/** GET /api/detailing/journey event. */
export interface JourneyEventInput {
  at: string | null;
  kind: string;
  label: string;
  detail?: string;
}

/** Runner check-in / mobile event (GET /api/detailing/completed/[id] `events`). */
export interface RunnerEventInput {
  type: string;
  status: string | null;
  remarks: string | null;
  runnerName: string | null;
  createdAt: string | null;
}

/** GET /api/detailing/history event. */
export interface AuditHistoryInput {
  at: string;
  kind: string;
  label: string;
  detail: string | null;
  actor: string | null;
  /** The actor's current display name, resolved server-side; wins over `actor`. */
  actorName?: string | null;
}

const KIND_TONE: Record<string, SemanticTone> = {
  CREATED: 'neutral',
  JOB_CREATED: 'neutral',
  CARRY_FORWARD: 'warning',
  REPL_REJECTED: 'warning',
  MANUAL: 'info',
  PROMOTE: 'info',
  REOPENED: 'info',
  JOB_REOPENED: 'info',
  EDITED: 'info',
  RENTAL_STATE_CHANGED: 'info',
  ATTENDED: 'success',
  READY_RETURN: 'info',
  COMPLETED: 'success',
  MOBILE_COMPLETED: 'success',
  REPORT_SUBMITTED: 'success',
  RECOVERY_ACCEPTED: 'success',
  RECOVERY_ASSIGNED: 'info',
  RECOVERY_RETURNED: 'warning',
  RECOVERY_PENDED: 'warning',
  RECOVERY_PEND_REPLACEMENT: 'warning',
  RECOVERY_STATUS: 'success',
  RECOVERY_CANCELLED: 'danger',
  RECOVERY_OUTCOME_FIXED: 'success',
  RECOVERY_OUTCOME_WORKSHOP: 'info',
  RECOVERY_OUTCOME_OUTSOURCED: 'info',
  REVOKED: 'danger',
  MOBILE_CANCELLED: 'danger',
  MARKED_FAILED: 'danger',
  CLAIM_EARLY_START_AUTHORIZED: 'success',
  CLAIM_EARLY_START_DECLINED: 'warning',
  EARLY_JOB_TAGGED: 'info',
  EARLY_JOB_UNTAGGED: 'neutral',
  EARLY_JOB_DEPARTED: 'success',
  EARLY_JOB_LATE: 'warning',
  EARLY_JOB_RESTORED: 'success',
  JOB_CANCELLED: 'danger',
  SCOPE_REMOVED: 'warning',
  CCR_REASSIGNED: 'warning',
  STATUS: 'success',
  MOVE: 'info',
  UPDATE: 'neutral',
};

export const toneForKind = (kind: string): SemanticTone => KIND_TONE[kind] ?? 'neutral';

const eventId = (source: string, kind: string, at: string | null, title: string) =>
  `${source}:${kind}:${at ?? 'undated'}:${title}`;

export function fromJourney(events: readonly JourneyEventInput[]): CaseHistoryEvent[] {
  return events.map((e) => ({
    id: eventId('journey', e.kind, e.at, e.label),
    at: e.at,
    title: e.label,
    detail: e.detail ?? null,
    tone: toneForKind(e.kind),
  }));
}

export function fromRunnerEvents(
  events: readonly RunnerEventInput[],
  label: (e: RunnerEventInput) => string,
): CaseHistoryEvent[] {
  return events.map((e) => {
    const title = label(e);
    return {
      id: eventId('runner', `${e.type}:${e.status ?? ''}:${e.runnerName ?? ''}`, e.createdAt, title),
      at: e.createdAt,
      title,
      detail: e.remarks,
      actor: e.runnerName,
      tone: toneForKind(e.type),
    };
  });
}

export function fromAuditHistory(events: readonly AuditHistoryInput[]): CaseHistoryEvent[] {
  // Same-second audit rows can repeat kind + label — number the repeats so
  // every row keeps a distinct id.
  const seen = new Map<string, number>();
  return events.map((e) => {
    const base = eventId('audit', e.kind, e.at, e.label);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return {
      id: n === 0 ? base : `${base}#${n}`,
      at: e.at,
      title: e.label,
      detail: e.detail,
      actor: e.actorName || e.actor,
      tone: toneForKind(e.kind),
    };
  });
}

const time = (at: string | null) => (at ? new Date(at).getTime() : Number.NEGATIVE_INFINITY);

/** Merge several sources newest first (undated last), dropping repeated events. */
export function mergeHistory(...lists: readonly (readonly CaseHistoryEvent[])[]): CaseHistoryEvent[] {
  const byId = new Map<string, CaseHistoryEvent>();
  for (const e of lists.flat()) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].toSorted((a, b) => time(b.at) - time(a.at));
}

export interface HistoryPage {
  page: number;
  pageCount: number;
  start: number;
  visible: CaseHistoryEvent[];
}

/** One page of events; a page past the end clamps to the last page. */
export function pageHistory(events: readonly CaseHistoryEvent[], page: number, size: number): HistoryPage {
  const pageCount = Math.ceil(events.length / size);
  const current = Math.max(0, Math.min(page, pageCount - 1));
  const start = current * size;
  return { page: current, pageCount, start, visible: events.slice(start, start + size) };
}
