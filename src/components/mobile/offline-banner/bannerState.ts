/**
 * Pure state derivation for {@link OfflineBanner}.
 *
 * Three visible states plus hidden:
 *  - Amber: offline, or at least one item is actively waiting/retrying
 *    (`pending - failed > 0`). Carries Retry now + Review.
 *  - Calm neutral ("attention"): online, nothing actively retrying, but some
 *    items are set aside after exhausting their retries — retrying does
 *    nothing for a set-aside item, so no Retry control, just a link to
 *    /m/sync to review submissions individually.
 *  - Green "Synced" flash: fires once the actively-retrying count (not the
 *    raw queue length, which still includes set-aside items) drops to zero
 *    while online.
 *
 * Hidden on the sync screen itself — its header already carries "Retry all"
 * and the fixed bar would cover it — and whenever there is nothing to show.
 */

export type BannerVisualState = 'hidden' | 'amber' | 'attention' | 'synced';

export interface DeriveBannerStateInput {
  online: boolean;
  pending: number;
  failed: number;
  showSynced: boolean;
  onSyncPage: boolean;
}

export function deriveBannerState({
  online,
  pending,
  failed,
  showSynced,
  onSyncPage,
}: DeriveBannerStateInput): BannerVisualState {
  if (onSyncPage) return 'hidden';

  // Items still actively waiting/retrying — excludes those set aside after
  // exhausting their retries, which Retry can't do anything for.
  const activePending = Math.max(0, pending - failed);
  const showAmber = !online || activePending > 0;
  // Online, nothing actively retrying, but some items are parked — a calmer
  // bar since there is nothing to actively wait on, just a human decision.
  const showNeedsAttention = online && !showAmber && failed > 0;

  if (!showAmber && !showNeedsAttention && !showSynced) return 'hidden';
  if (showAmber) return 'amber';
  if (showNeedsAttention) return 'attention';
  return 'synced';
}

export interface AmberLabelInput {
  online: boolean;
  pending: number;
  failed: number;
}

/** Label for the amber bar — offline / actively syncing / parked-with-failures. */
export function amberLabel({ online, pending, failed }: AmberLabelInput): string {
  const attentionSuffix = failed > 0 ? ` · ${failed} need attention` : '';
  if (!online) {
    return `Offline — ${pending} queued, will sync when back online${attentionSuffix}`;
  }
  if (failed > 0) {
    return `${pending} queued${attentionSuffix}`;
  }
  return `Syncing ${pending} queued ${pending === 1 ? 'item' : 'items'}…`;
}
