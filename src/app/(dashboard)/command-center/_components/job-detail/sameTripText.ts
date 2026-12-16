import { fmtMoneyShort } from '@/lib/format/number';
import type { RetroResult, TripView } from '../../_lib/useSameTrip';

type Claim = TripView['members'][number]['claims'][number];
type ManualKind = RetroResult['needsManualAmend'][number]['kind'];

/** SGD amount as the office reads it: "SGD 2", "SGD 25", "SGD 2.50". */
export function sgdAmount(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return fmtMoneyShort(n);
}

/** One claim line of the Same trip card, in the office's words — with the line's real amount. */
export function sameTripClaimLine(c: Pick<Claim, 'state' | 'failed' | 'amount'>): string {
  switch (c.state) {
    case 'PAYS': return `${sgdAmount(c.amount)} pays`;
    case 'SAME_TRIP_ZERO': return `${sgdAmount(0)} — same trip`;
    case 'APPROVED_NEEDS_AMEND': return 'Approved — amend by hand';
    case 'NEEDS_MANUAL': return c.failed ? `Failed visit ${sgdAmount(c.amount)} — deduct by hand` : 'Still pays — amend by hand';
    default: return 'No claim yet';
  }
}

const MANUAL_LABEL: Record<ManualKind, (amount: number) => string> = {
  CLAIM_APPROVED: () => 'Approved — amend by hand',
  FAILED_VISIT: (amount) => `Failed visit ${sgdAmount(amount)} — deduct by hand`,
  INCENTIVE: () => 'Incentive — remove by hand',
  NO_EMAIL: () => 'No CCR email — check by hand',
};

/** What to tell the office after a link: claims zeroed, and what is left to do by hand. */
export function retroNotices(retro: RetroResult): string[] {
  const lines: string[] = [];
  if (retro.error) lines.push('Linked. Some claims could not be updated — check the claim lines below.');
  if (retro.amended > 0) lines.push(`${retro.amended} ${retro.amended === 1 ? 'claim' : 'claims'} set to ${sgdAmount(0)}.`);
  for (const m of retro.needsManualAmend) {
    lines.push(`${m.vehicleNumber ?? 'Job'}${m.ccr ? ` · ${m.ccr}` : ''}: ${MANUAL_LABEL[m.kind](m.amount)}`);
  }
  return lines;
}
