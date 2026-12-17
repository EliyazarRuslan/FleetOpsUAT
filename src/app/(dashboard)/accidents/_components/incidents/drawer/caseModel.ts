/**
 * Pure mapping for the incident drawer: case DTO → edit values (the strings
 * useCaseEdit and casePatch speak), events → CaseHistory rows, and the
 * status pipeline's buttons. No React.
 */
import { fmtDateTime } from '@/lib/format/date';
import { CASE_FIELDS, type CaseFieldKey } from '@/lib/accidents/casePatch';
import { CLAIM_OUTCOME_LABELS, CLAIM_STATUS_LABELS, CLAIMING_LABELS, COVERAGE_LABELS, SEVERITY_LABELS } from '@/lib/accidents/labels';
import { ACCIDENT_STATUSES, nextStatuses, STATUS_LABELS, type AccidentStatus } from '@/lib/accidents/vocabulary';
import type { CaseEventDto, IncidentCaseDto } from '@/lib/accidents/web/types';
import { nowSgDateTimeInput } from '@/components/ui/form/dateValues';
import type { CaseHistoryEvent } from '@/components/ui/case/historyEvents';
import { fmtSgDate, sgDateString } from '@/lib/sgTime';

/** Where each editable key reads its current value on the DTO. */
function rawValue(c: IncidentCaseDto, key: CaseFieldKey): string | null {
  if (key in c.timeline) return c.timeline[key as keyof IncidentCaseDto['timeline']];
  if (key in c.insurance) return c.insurance[key as keyof IncidentCaseDto['insurance']];
  if (key in c.repair) {
    const v = c.repair[key as keyof IncidentCaseDto['repair']];
    return v == null ? null : String(v);
  }
  const v = (c as unknown as Record<string, unknown>)[key];
  return v == null ? null : String(v);
}

/** The edit-form string for one field: SGT picker values for dates, '' for empty. */
export function fieldValue(c: IncidentCaseDto, key: CaseFieldKey): string {
  const raw = rawValue(c, key);
  if (!raw) return '';
  const kind = CASE_FIELDS[key].kind;
  if (kind === 'datetime') return nowSgDateTimeInput(new Date(raw));
  if (kind === 'date') return sgDateString(new Date(raw));
  return raw;
}

export function fieldValues(c: IncidentCaseDto, keys: readonly CaseFieldKey[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, fieldValue(c, k)]));
}

const ENUM_LABELS: Partial<Record<CaseFieldKey, Record<string, string>>> = {
  severity: SEVERITY_LABELS, coverage: COVERAGE_LABELS, claiming: CLAIMING_LABELS,
  claimStatus: CLAIM_STATUS_LABELS, claimOutcome: CLAIM_OUTCOME_LABELS,
};

/** Read-view text for one field ('' hides it in CaseSection). */
export function fieldText(c: IncidentCaseDto, key: CaseFieldKey): string {
  const raw = rawValue(c, key);
  if (!raw) return '';
  const kind = CASE_FIELDS[key].kind;
  if (kind === 'datetime') return fmtDateTime(raw);
  if (kind === 'date') return fmtSgDate(raw);
  return ENUM_LABELS[key]?.[raw] ?? raw;
}

export interface PipelineMove {
  to: AccidentStatus;
  label: string;
  /** Forward along the pipeline (primary) or a correction back (secondary). */
  forward: boolean;
}

const order = (s: AccidentStatus) => ACCIDENT_STATUSES.indexOf(s);

export function pipelineMoves(from: AccidentStatus): PipelineMove[] {
  return nextStatuses(from).map((to) => {
    const forward = from !== 'CLOSED' && order(to) > order(from);
    return { to, forward, label: forward ? `Move to ${STATUS_LABELS[to].toLowerCase()}` : `Back to ${STATUS_LABELS[to].toLowerCase()}` };
  });
}

const statusLabel = (v: string | null) => (v && v in STATUS_LABELS ? STATUS_LABELS[v as AccidentStatus] : v ?? '—');

const KIND_TITLE: Record<CaseEventDto['kind'], string> = {
  STATUS: 'Status', FIELD: 'Field changed', COST: 'Cost', REPORT: 'Statement', NRIC_REVEAL: 'NRIC revealed',
  BOOKING_OVERRIDE: 'Booking override', ATTACHMENT: 'Attachment',
};

function eventTitle(e: CaseEventDto): string {
  if (e.kind === 'STATUS') return e.from ? `${statusLabel(e.from)} → ${statusLabel(e.to)}` : `Opened · ${statusLabel(e.to)}`;
  if (e.kind === 'FIELD') return `${e.note ?? 'Field'} changed`;
  if (e.kind === 'REPORT') return `Statement ${(e.to ?? '').toLowerCase()}`;
  if (e.kind === 'NRIC_REVEAL') return `NRIC revealed (${e.to ?? ''})`;
  return KIND_TITLE[e.kind];
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** FIELD values: stored instants read as SGT, codes as written. */
const fieldShown = (v: string | null) => (v == null ? '—' : ISO_INSTANT.test(v) ? fmtDateTime(v) : v);

function eventDetail(e: CaseEventDto): string | null {
  if (e.kind === 'FIELD') return `${fieldShown(e.from)} → ${fieldShown(e.to)}`;
  if (e.kind === 'COST' || e.kind === 'ATTACHMENT') return [e.from && `was ${e.from}`, e.to, e.note].filter(Boolean).join(' · ') || null;
  return e.kind === 'STATUS' ? e.note : e.note ?? null;
}

const TONE: Record<CaseEventDto['kind'], CaseHistoryEvent['tone']> = {
  STATUS: 'info', FIELD: 'neutral', COST: 'neutral', REPORT: 'success', NRIC_REVEAL: 'warning', BOOKING_OVERRIDE: 'warning', ATTACHMENT: 'neutral',
};

/** Newest first, like every other case history. */
export function historyEvents(events: readonly CaseEventDto[]): CaseHistoryEvent[] {
  return [...events].reverse().map((e) => ({
    id: String(e.id), at: e.at, title: eventTitle(e), detail: eventDetail(e), actor: e.actorName, tone: TONE[e.kind],
  }));
}
