import type { SemanticTone } from '@/components/ui/StatusBadge';

/** Workflow action verbs (src/server/workflow/types.ts) as history wording. */
const LABELS: Record<string, string> = {
  START: 'Requested',
  APPROVE: 'Approved',
  REJECT: 'Rejected',
  REASSIGN: 'Reassigned',
  DELEGATE: 'Delegated',
  CANCEL: 'Cancelled',
  ESCALATE: 'Escalated',
};

const TONES: Record<string, SemanticTone> = {
  START: 'info',
  APPROVE: 'success',
  REJECT: 'danger',
  ESCALATE: 'warning',
};

function sentenceCase(raw: string): string {
  const text = raw.replace(/_/g, ' ').trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function actionLabel(action: string): string {
  return LABELS[action] ?? sentenceCase(action);
}

export function actionTone(action: string): SemanticTone {
  return TONES[action] ?? 'neutral';
}

/**
 * Name on a history line. A request raised by the system on someone's behalf
 * (mobile CCR reopen) has no actor, so it is credited to the requester.
 */
export function historyActorName(
  rec: { action: string; actorName: string | null },
  requester: string | null,
): string {
  if (rec.actorName) return rec.actorName;
  if (rec.action === 'START' && requester) return requester;
  return 'System';
}
