'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import CompletedFilterBar from '@/components/mobile/CompletedFilterBar';
import MyStatsBar from '@/components/mobile/MyStatsBar';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { EMPTY_COMPLETED_FILTER, type CompletedFilter } from '@/lib/mobile/completedFilter';
import { useAssignmentsList, type AssignmentTab } from './useAssignmentsList';
import AssignmentTabs from './_components/AssignmentTabs';
import AssignmentsBody from './_components/AssignmentsBody';

/**
 * Assignments list screen — mobile-web console.
 *
 * Mirrors the native Android AssignmentsScreen:
 *  - CenterAligned title "Assignments" with Refresh + Logout in the action bar
 *  - LinearProgress stripe while reloading (via refetching state)
 *  - Full-screen Spinner on first load
 *  - EmptyState when list is empty
 *  - Vertically scrollable list of AssignmentCard rows
 */
export default function AssignmentsPage() {
  const router = useRouter();
  const { logout, user } = useMobileAuth();
  // Stamped once per visit — the greeting matches when they opened the app,
  // not a clock that flips mid-scroll.
  const [greeting] = useState(greetingNow);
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
  } = useAssignmentsList(tab, filter);

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const clearFilters = useCallback(() => setFilter(EMPTY_COMPLETED_FILTER), []);

  // 401 → bounce to login
  if (unauthorized) {
    handleLogout();
    return null;
  }

  // Revalidation stripe + spinning refresh icon (not on the very first load).
  const revalidating = isFetching && !isLoading;
  const total = assignments?.length ?? 0;
  const showFilters = tab === 'completed' && !isLoading && !isError && total > 0;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Assignments"
        subtitle={user ? `${greeting}, ${firstNameOf(user.fullName, user.email)}` : undefined}
        actions={
          <>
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
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* ── My Jobs summary strip ─────────────────────────────────────── */}
      <MyStatsBar />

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
          onRefresh={handleRefresh}
          onClearFilters={clearFilters}
        />
      </div>
    </div>
  );
}

// ── Greeting helpers ──────────────────────────────────────────────────────────

/** Time-of-day salutation off the device clock: <12 Morning, <18 Afternoon. */
function greetingNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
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
