/** Badge copy and tone for a signing, exactly as the spec words it. */
import type { SigningStatus, StampStatus } from './types';

export type BadgeTone = 'warning' | 'success' | 'danger' | 'neutral';
export interface BadgeState {
  status: SigningStatus;
  stampStatus: StampStatus | null;
  signerName: string | null;
  unableReason: string | null;
  noOpenVisit?: boolean;
  jobFailed?: boolean;
}

export const UNABLE_REASON_LABEL: Record<string, string> = {
  customer_refused: 'Customer refused',
  signatory_absent: 'Signatory absent',
  other: 'Other',
};

export function signingBadge(state: BadgeState): { label: string; compact: string; tone: BadgeTone } {
  switch (state.status) {
    case 'placing':
      return { label: 'Place signature box', compact: 'Place box', tone: 'warning' };
    case 'awaiting':
      if (state.jobFailed) return { label: 'Job failed — not signed', compact: 'Job failed', tone: 'danger' };
      if (state.noOpenVisit) return { label: 'Awaiting signature — no open visit', compact: 'No open visit', tone: 'warning' };
      return { label: 'Awaiting signature', compact: 'Awaiting', tone: 'warning' };
    case 'signed': {
      if (state.stampStatus === 'failed') return { label: 'Signed — stamping failed (Retry)', compact: 'Stamp failed', tone: 'danger' };
      const name = state.signerName?.trim() || 'customer';
      const suffix = state.stampStatus === 'pending' ? ' — preparing PDF' : '';
      return { label: `Signed by ${name}${suffix}`, compact: 'Signed', tone: 'success' };
    }
    case 'unable':
      return {
        compact: 'Unsigned',
        label: `Agreement unsigned — ${UNABLE_REASON_LABEL[state.unableReason ?? ''] ?? 'No reason given'}`,
        tone: 'danger',
      };
    case 'voided':
      return { label: 'Voided', compact: 'Voided', tone: 'neutral' };
    case 'replaced':
      return { label: 'Replaced', compact: 'Replaced', tone: 'neutral' };
  }
}
