'use client';

import SegmentedTabs, { type SegmentOption } from '@/components/mobile/kit/SegmentedTabs';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import type { RecoveryTab } from '../_lib/recoveryList';

const TABS: readonly SegmentOption<RecoveryTab>[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed · 60 days' },
];

interface RecoveriesToolbarProps {
  isLead: boolean;
  mySlot: 1 | 2 | 3 | null;
  canDecide: boolean;
  /** Open recoveries in the pool; undefined until the list loads. */
  activeCount: number | undefined;
  tab: RecoveryTab;
  onTab: (tab: RecoveryTab) => void;
}

/** Your roster role, today — one line, only for rostered SRTs. */
function RoleLine({ isLead, mySlot }: { isLead: boolean; mySlot: 1 | 2 | 3 | null }) {
  const slot = isLead ? 1 : mySlot;
  if (slot == null) return null;
  return (
    <p className="m-0 flex items-center gap-2 rounded-md border border-[var(--color-primary)]/40 bg-[var(--color-primary-50)] px-3 py-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)]">
      {isLead && <span aria-hidden>👑</span>}
      You are No. {slot} SRT today — tap a breakdown to review, assign or proceed.
    </p>
  );
}

/**
 * Compact controls above the recovery list: roster role, one summary line
 * (open count + send queue, linking to Sync) and the Active / Completed tabs.
 */
export default function RecoveriesToolbar({ isLead, mySlot, canDecide, activeCount, tab, onTab }: RecoveriesToolbarProps) {
  return (
    <div className="flex flex-col gap-3 px-4 pt-3">
      {canDecide && <RoleLine isLead={isLead} mySlot={mySlot} />}
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-mobile-support text-neutral-600">
          {activeCount == null ? (
            'Checking recoveries…'
          ) : (
            <>
              <span className="font-bold tabular-nums text-charcoal">{activeCount}</span>{' '}
              {activeCount === 1 ? 'open recovery' : 'open recoveries'}
            </>
          )}
        </p>
        <SyncIndicator />
      </div>
      <SegmentedTabs options={TABS} value={tab} onChange={onTab} label="Recovery tabs" />
    </div>
  );
}
