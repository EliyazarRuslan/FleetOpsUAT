'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import ClaimRow from '@/components/mobile/ClaimRow';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { cn } from '@/lib/utils';
import type { CustomerClaimDto } from '@/lib/mobile/types';

// ── Query key factory ─────────────────────────────────────────────────────────

const CLAIMS_QUERY_KEY = ['mobile-claims'] as const;

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * "My Claims" — mobile-web console.
 *
 * Lists the customer claims raised by this mobile user, mirroring the
 * Customer Charges screen styling (MobileHeader, revalidation stripe, card
 * list, loading / error / empty states). A prominent "+ New Claim" CTA opens
 * the capture form at /m/claims/new.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function MyClaimsPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();

  const {
    data: claims,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<CustomerClaimDto[], Error>({
    queryKey: CLAIMS_QUERY_KEY,
    queryFn: ({ signal }) =>
      mobileApi.get<CustomerClaimDto[]>('/api/mobile/customer-claims', signal),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const handleNewClaim = useCallback(() => {
    router.push('/m/claims/new');
  }, [router]);

  // 401 → bounce to login
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

  const visibleClaims = claims ?? [];

  return (
    <div className="flex flex-1 flex-col">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <MobileHeader
        title="My Claims"
        subtitle={
          visibleClaims.length > 0
            ? `${visibleClaims.length} ${visibleClaims.length === 1 ? 'claim' : 'claims'}`
            : undefined
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={isFetching}
              aria-label="Refresh claims"
            >
              <RefreshIcon spinning={isFetching && !isLoading} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              aria-label="Sign out"
            >
              <LogoutIcon />
            </Button>
          </>
        }
      />

      {/* ── Revalidation stripe ──────────────────────────────────────────── */}
      {isFetching && !isLoading && (
        <div
          aria-hidden
          className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]"
        >
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* ── New Claim CTA ────────────────────────────────────────────────── */}
      <div className="px-4 pt-3 pb-1">
        <Button
          size="lg"
          className="w-full font-semibold"
          onClick={handleNewClaim}
          icon={
            <svg
              className="size-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          New Claim
        </Button>
      </div>

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load claims"
              description={error.message}
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : visibleClaims.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              title="No claims yet"
              description="Tap New Claim to capture an ERP, parking, petrol, or damages claim."
              action={
                <Button variant="command" size="sm" onClick={handleNewClaim}>
                  New Claim
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-3 px-4 pb-4 pt-2">
            {visibleClaims.map((claim) => (
              <li key={claim.id}>
                <ClaimRow claim={claim} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={cn('size-5', spinning && 'animate-spin')}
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
