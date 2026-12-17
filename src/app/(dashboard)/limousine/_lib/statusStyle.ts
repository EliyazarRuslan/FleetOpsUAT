import type { StatusTone } from '@/components/ui/StatusBadge';
import { SEMANTIC_TONE_CLASSES, type SemanticTone } from '@/components/ui/statusTones';
import type { InvoiceStage } from './jobList';

/**
 * The one status → tone map for Limousine and Chauffeur jobs: list badges,
 * the Route panel's status pill, calendar chips and the calendar legend all
 * read from here, through the shared `--status-*` tokens.
 */
export type JobStatusKind = 'UNASSIGNED' | 'ASSIGNED' | 'FARM_OUT' | 'COMPLETED';

export const JOB_STATUS_TONE: Record<JobStatusKind, SemanticTone> = {
  UNASSIGNED: 'warning',
  ASSIGNED: 'success',
  FARM_OUT: 'info',
  COMPLETED: 'neutral',
};

/** Assigned splits into in-house and Farm-Out, each with its own tone. */
export function jobStatusKind(status: 'UNASSIGNED' | 'ASSIGNED' | 'COMPLETED', farmOut: boolean): JobStatusKind {
  return status === 'ASSIGNED' && farmOut ? 'FARM_OUT' : status;
}

/** A Completed job's pill moves on with its Maximo invoice: Invoice Created (violet), then Invoice Billed (muted — closed). */
export const INVOICE_STAGE_LABEL: Record<InvoiceStage, string> = { created: 'Invoice Created', billed: 'Invoice Billed' };
export const INVOICE_STAGE_BADGE: Record<InvoiceStage, { tone: StatusTone; className?: string }> = {
  created: { tone: 'neutral', className: 'bg-[var(--status-violet-bg)] text-[var(--status-violet-fg)]' },
  billed: { tone: 'muted' },
};

/** Fill + text of a status pill or chip. */
export function jobStatusClass(kind: JobStatusKind): string {
  return SEMANTIC_TONE_CLASSES[JOB_STATUS_TONE[kind]];
}

/** Calendar only: a Chauffeur job not yet Completed is told apart by the violet accent. */
export const CHAUFFEUR_OPEN_CLASS = 'bg-[var(--status-violet-bg)] text-[var(--status-violet-fg)]';

/** Farm-Out costing: the subcon's figure in "SGD 60 (SGD 50)", and the margin (red when negative). */
export const SUBCON_COST_TEXT = 'text-[var(--status-caution-fg)]';
export const MARGIN_TEXT = 'text-[var(--status-success-fg)]';
export const NEGATIVE_MARGIN_TEXT = 'text-[var(--status-danger-fg)]';

export function marginTextClass(cents: number | null): string {
  return cents !== null && cents < 0 ? NEGATIVE_MARGIN_TEXT : MARGIN_TEXT;
}
