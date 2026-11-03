import type { SectionStatus } from '@/components/mobile/kit/sectionState';
import type { ClaimState, FormState, ReplacementDecision } from '../_components/types';

/**
 * New Recovery sections: vehicle and situation first (what dispatch needs),
 * then customer details, then the optional extras (schedule / claim /
 * overtime) revealed on demand. Pure.
 */

export type NewRecoverySectionId = 'vehicle' | 'situation' | 'customer' | 'extras' | 'assign' | 'notes';

export const NEW_RECOVERY_ORDER: readonly NewRecoverySectionId[] = ['vehicle', 'situation', 'customer', 'extras', 'assign', 'notes'];

export const NEW_RECOVERY_TITLE: Readonly<Record<NewRecoverySectionId, string>> = {
  vehicle: 'Vehicle',
  situation: 'Situation',
  customer: 'Customer',
  extras: 'Schedule, claim & overtime',
  assign: 'Assign',
  notes: 'Notes',
};

export const newRecoveryDomId = (id: NewRecoverySectionId): string => `nr-${id}`;

export interface NewRecoveryView {
  status: SectionStatus;
  summary: string | null;
  defaultOpen: boolean;
}

export interface NewRecoveryInput {
  form: FormState;
  joinedScope: string;
  replacement: ReplacementDecision | null;
  claim: ClaimState;
  otIncomplete: boolean;
  vehicleError: string;
  assigneeLabel: string;
}

const join = (parts: readonly (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

const REPLACEMENT_WORD: Record<ReplacementDecision, string> = { NEEDED: 'Replacement needed', NONE: 'No replacement' };

function statusFor(id: NewRecoverySectionId, i: NewRecoveryInput): SectionStatus {
  switch (id) {
    case 'vehicle':
      if (i.vehicleError) return 'error';
      return i.form.vehicleNumber.trim() ? 'complete' : 'needs-input';
    case 'situation':
      return i.joinedScope && i.replacement !== null ? 'complete' : 'needs-input';
    case 'extras':
      return i.otIncomplete ? 'error' : 'optional';
    case 'assign':
      return 'complete';
    default:
      return 'optional';
  }
}

function summaryFor(id: NewRecoverySectionId, i: NewRecoveryInput): string | null {
  const f = i.form;
  const tier = (['claim12', 'claim25', 'claim32', 'claim40'] as const).find((k) => i.claim[k]);
  switch (id) {
    case 'vehicle':
      return join([f.vehicleNumber.trim(), f.vehicleModel]);
    case 'situation':
      return join([i.joinedScope, f.location, i.replacement && REPLACEMENT_WORD[i.replacement]]);
    case 'customer':
      return join([f.company, f.customerName]);
    case 'extras':
      return join([i.claim.detailDate, i.claim.startTime, tier && `$${tier.slice(5)} tier`, i.claim.overtimeStart && `OT from ${i.claim.overtimeStart}`]);
    case 'assign':
      return i.assigneeLabel || null;
    case 'notes':
      return f.remarks.trim() || null;
  }
}

export function deriveNewRecoverySections(i: NewRecoveryInput): Record<NewRecoverySectionId, NewRecoveryView> {
  const entries = NEW_RECOVERY_ORDER.map((id) => [
    id,
    {
      status: statusFor(id, i),
      summary: summaryFor(id, i),
      // Vehicle and situation are what dispatch needs first — open from the start.
      defaultOpen: id === 'vehicle' || id === 'situation',
    },
  ] as const);
  return Object.fromEntries(entries) as Record<NewRecoverySectionId, NewRecoveryView>;
}
