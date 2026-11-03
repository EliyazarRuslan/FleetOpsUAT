'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import CompletedFilterBar from '@/components/mobile/CompletedFilterBar';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { EMPTY_COMPLETED_FILTER, type CompletedFilter } from '@/lib/mobile/completedFilter';
import { prefetchActiveJobDetails } from '@/lib/mobile/prefetchJobs';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { useAssignmentsList, type AssignmentTab } from './useAssignmentsList';
import AssignmentTabs from './_components/AssignmentTabs';
import AssignmentsBody from './_components/AssignmentsBody';
import JobsSummary from './_components/JobsSummary';

/**
 * Jobs screen — the field worker's daily starting point.
 *
 *  - Compact greeting + date, small sync indicator, Refresh + Sign out
 *  - Compact tappable summary (active · done today · send queue)
 *  - Active tab: Continue your visit → Next up (with the reason) → other jobs
 *  - Honest empty / offline / error / stale states (never "up to date" on a
 *    failed or offline check)
 */
export default function AssignmentsPage() {
  const router = useRouter();
  const { logout, user } = useMobileAuth();
  // Stamped once per visit — the greeting matches when they opened the app,
  // not a clock that flips mid-scroll.
  const [greeting] = useState(greetingNow);
  const [today] = useState(todayLabel);
  const [tab, setTab] = useState<AssignmentTab>('active');
  // Completed-tab filters — search + native calendar day/month pickers.
  const [filter, setFilter] = useState<CompletedFilter>(EMPTY_COMPLETED_FILTER);

  const {
    assignments,
    isLoading,
    isFetching,
    isError,
    errorMessage,
    refetch,
    unauthorized,
    completedGroups,
    shownCount,
    filtersActive,
    checkedAt,
  } = useAssignmentsList(tab, filter);

  // Warm the persisted cache with each active detailing job's detail record
  // (recovery-lane jobs are not on this feed but the form falls back to it)
  // so the form still opens offline. Online only; throttled to once per
  // distinct active-list snapshot so it doesn't refire on every re-render.
  const queryClient = useQueryClient();
  const { online } = useOfflineQueue();
  const prefetchedFor = useRef<string>('');
  useEffect(() => {
    if (!online || !assignments || tab !== 'active') return;
    const sig = assignments.map((a) => a.id).join(',');
    if (sig === prefetchedFor.current) return;
    prefetchedFor.current = sig;
    void prefetchActiveJobDetails(queryClient, assignments);
  }, [online, assignments, tab, queryClient]);

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const clearFilters = useCallback(() => setFilter(EMPTY_COMPLETED_FILTER), []);

  // 401 → bounce to login (effect, not render — logout during render fights the
  // auth gate and looks like a refresh/blink loop on App Proxy).
  useEffect(() => {
    if (!unauthorized) return;
    handleLogout();
  }, [unauthorized, handleLogout]);

  if (unauthorized) {
    return null;
  }

  // Revalidation stripe + spinning refresh icon (not on the very first load).
  const revalidating = isFetching && !isLoading;
  const total = assignments?.length ?? 0;
  const showFilters = tab === 'completed' && !isLoading && !isError && total > 0;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Jobs"
        subtitle={user ? `${greeting}, ${firstNameOf(user.fullName, user.email)} · ${today}` : today}
        actions={
          <>
            <SyncIndicator />
            <MobileHeaderAction
              onClick={handleRefresh}
              disabled={isFetching}
              label="Refresh assignments"
            >
              <RefreshIcon spinning={revalidating} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      {/* Revalidation stripe (not shown on the very first load) */}
      {revalidating && (
        <div
          aria-hidden
          className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]"
        >
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)] motion-reduce:animate-none" />
        </div>
      )}

      {/* ── Compact summary: active · done today · send queue ─────────── */}
      <JobsSummary onShowTab={setTab} />

      {/* ── Active / Completed tabs (segmented control) ───────────────── */}
      <AssignmentTabs tab={tab} onChange={setTab} />

      {/* ── Completed filters — search + calendar day/month ───────────── */}
      {showFilters && (
        <CompletedFilterBar
          filter={filter}
          onChange={setFilter}
          shown={shownCount}
          total={total}
        />
      )}

      {/* ── Body ─────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        <AssignmentsBody
          tab={tab}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          assignments={assignments}
          completedGroups={completedGroups}
          shownCount={shownCount}
          filtersActive={filtersActive}
          checkedAt={checkedAt}
          online={online}
          onRefresh={handleRefresh}
          onClearFilters={clearFilters}
          onShowTab={setTab}
        />
      </div>
    </div>
  );
}

// ── Greeting helpers ──────────────────────────────────────────────────────────

/** Time-of-day salutation off the device clock: <12 morning, <18 afternoon. */
function greetingNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** "Mon 13 Oct" — Singapore calendar day. */
function todayLabel(): string {
  return new Date().toLocaleDateString('en-SG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Singapore',
  });
}

/** First word of the full name; email localpart when the name is blank. */
function firstNameOf(fullName: string, email: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || email.split('@')[0];
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function LogoutIcon() {
  return (
    <svg
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
      />
    </svg>
  );
}
