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

export function signingBadge(state: BadgeState): { label: string; tone: BadgeTone } {
  switch (state.status) {
    case 'placing':
      return { label: 'Place signature box', tone: 'warning' };
    case 'awaiting':
      if (state.jobFailed) return { label: 'Job failed — not signed', tone: 'danger' };
      if (state.noOpenVisit) return { label: 'Awaiting signature — no open visit', tone: 'warning' };
      return { label: 'Awaiting signature', tone: 'warning' };
    case 'signed':
      if (state.stampStatus === 'failed') return { label: 'Signed — stamping failed (Retry)', tone: 'danger' };
      return { label: `Signed by ${state.signerName?.trim() || 'customer'}`, tone: 'success' };
    case 'unable':
      return {
        label: `Agreement unsigned — ${UNABLE_REASON_LABEL[state.unableReason ?? ''] ?? 'No reason given'}`,
        tone: 'danger',
      };
    case 'voided':
      return { label: 'Voided', tone: 'neutral' };
    case 'replaced':
      return { label: 'Replaced', tone: 'neutral' };
  }
}
