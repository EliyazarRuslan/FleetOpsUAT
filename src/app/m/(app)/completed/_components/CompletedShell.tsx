'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import SegmentedTabs, { type SegmentOption } from '@/components/mobile/kit/SegmentedTabs';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { CompletedSegment } from '@/lib/mobile/routes';

const SEGMENTS: readonly SegmentOption<CompletedSegment>[] = [
  { value: 'jobs', label: 'Jobs' },
  { value: 'recovery', label: 'Recovery' },
];

interface CompletedShellProps {
  segment: CompletedSegment;
  onSegment: (segment: CompletedSegment) => void;
  /** Accessible name of the Refresh control for the open segment. */
  refreshLabel: string;
  onRefresh: () => void;
  isFetching: boolean;
  isLoading: boolean;
  /** Session is gone (401) — bounce to login. */
  unauthorized: boolean;
  children: ReactNode;
}

/**
 * Frame shared by both Completed jobs segments: header with Refresh (same
 * pattern as the Jobs screen), revalidation stripe and the Jobs | Recovery
 * segmented control. Each segment owns its own feed and passes its state in.
 */
export default function CompletedShell({
  segment,
  onSegment,
  refreshLabel,
  onRefresh,
  isFetching,
  isLoading,
  unauthorized,
  children,
}: CompletedShellProps) {
  const router = useRouter();
  const { logout } = useMobileAuth();

  // 401 → bounce to login (effect, not render — logout during render fights
  // the auth gate; same reason as the Jobs screen).
  useEffect(() => {
    if (!unauthorized) return;
    logout();
    router.replace('/m/login');
  }, [unauthorized, logout, router]);

  if (unauthorized) return null;

  // Revalidation stripe + spinning refresh icon (not on the very first load).
  const revalidating = isFetching && !isLoading;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Completed jobs"
        actions={
          <>
            <SyncIndicator />
            <MobileHeaderAction onClick={onRefresh} disabled={isFetching} label={refreshLabel}>
              <RefreshIcon spinning={revalidating} />
            </MobileHeaderAction>
          </>
        }
      />

      {revalidating && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)] motion-reduce:animate-none" />
        </div>
      )}

      <div className="px-4 pt-3">
        <SegmentedTabs options={SEGMENTS} value={segment} onChange={onSegment} label="Completed work" />
      </div>

      {children}
    </div>
  );
}
