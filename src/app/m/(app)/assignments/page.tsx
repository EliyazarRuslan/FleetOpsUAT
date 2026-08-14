'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import AssignmentCard from '@/components/mobile/AssignmentCard';
import CompletedFilterBar from '@/components/mobile/CompletedFilterBar';
import MyStatsBar from '@/components/mobile/MyStatsBar';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import {
  EMPTY_COMPLETED_FILTER,
  dayLabel,
  filterCompleted,
  groupByDay,
  hasActiveFilter,
  type CompletedFilter,
} from '@/lib/mobile/completedFilter';
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import { cn } from '@/lib/utils';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';

// ── Tabs ──────────────────────────────────────────────────────────────────────

type AssignmentTab = 'active' | 'completed';

const TABS: { value: AssignmentTab; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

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
    data: assignments,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<AssignmentCardType[], Error>({
    queryKey: tab === 'active' ? ['mobile-assignments'] : ['mobile-assignments', 'completed'],
    queryFn: ({ signal }) =>
      mobileApi.get<AssignmentCardType[]>(
        tab === 'active'
          ? '/api/mobile/assignments'
          : '/api/mobile/assignments?completed=1',
        signal,
      ),
    staleTime: 30_000,
    retry: (count, err) => {
      // Don't retry 401 — the session is gone; redirect to login instead.
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  // Completed tab: apply filters, then bucket into per-day groups with a
  // sticky date header — the flat 20-card list was unscannable.
  const completedGroups = useMemo(() => {
    if (tab !== 'completed' || !assignments) return [];
    return groupByDay(filterCompleted(assignments, filter));
  }, [tab, assignments, filter]);
  const shownCount = completedGroups.reduce((n, g) => n + g.cards.length, 0);
  const filtersActive = hasActiveFilter(filter);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  // 401 → bounce to login
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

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
              <RefreshIcon spinning={isFetching && !isLoading} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      {/* Revalidation stripe (not shown on the very first load) */}
      {isFetching && !isLoading && (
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
      <div className="px-4 pt-3">
        <div
          role="tablist"
          aria-label="Assignment status"
          className="flex rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-1"
        >
          {TABS.map(({ value, label }) => {
            const active = tab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(value)}
                className={cn(
                  'min-h-[44px] flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                  active
                    ? 'bg-[var(--color-primary-50)] text-[var(--color-primary-dark)] shadow-sm'
                    : 'text-neutral-500 hover:text-[var(--color-primary-dark)]',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Completed filters — search + calendar day/month ───────────── */}
      {tab === 'completed' && !isLoading && !isError && (assignments?.length ?? 0) > 0 && (
        <CompletedFilterBar
          filter={filter}
          onChange={setFilter}
          shown={shownCount}
          total={assignments?.length ?? 0}
        />
      )}

      {/* ── Body ─────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load assignments"
              description={error.message}
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : !assignments || assignments.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              title={tab === 'completed' ? 'No completed jobs' : 'No assignments'}
              description={
                tab === 'completed'
                  ? 'You have no completed jobs yet. Tap refresh to check again.'
                  : 'You have no assignments right now. Tap refresh to check again.'
              }
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Refresh
                </Button>
              }
            />
          </div>
        ) : tab === 'completed' ? (
          shownCount === 0 && filtersActive ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
              <EmptyState
                title="No jobs match"
                description="No completed jobs match your search or date filter."
                action={
                  <Button variant="command" size="sm" onClick={() => setFilter(EMPTY_COMPLETED_FILTER)}>
                    Clear filters
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="flex flex-col gap-4 px-4 py-3">
              {completedGroups.map((g) => (
                <section key={g.day || 'undated'} aria-label={dayLabel(g.day)}>
                  <div className="mb-2 flex items-baseline justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
                      {dayLabel(g.day)}
                    </h2>
                    <span className="rounded-full bg-[var(--color-warm-border)]/60 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-neutral-600">
                      {g.cards.length}
                    </span>
                  </div>
                  <ul className="flex flex-col gap-3">
                    {g.cards.map((a) => (
                      // One card PER VISIT of the same job — suffix the visit
                      // number so clone keys stay unique.
                      <li key={a.type === 'DETAILING' ? `${a.id}-${a.assignedPairSeq ?? 0}` : a.id}>
                        <AssignmentCard assignment={a} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : (
          <ul className="flex flex-col gap-3 px-4 py-3">
            {assignments.flatMap((a) =>
              // Shared with the "Active" stat above — see assignmentVisibility.
              showsOnAssignmentsTab(a) ? (
                <li key={a.id}>
                  <AssignmentCard assignment={a} />
                </li>
              ) : [],
            )}
          </ul>
        )}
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

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={`size-5 ${spinning ? 'animate-spin' : ''}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}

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
