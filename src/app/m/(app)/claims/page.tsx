'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { CustomerClaimDto } from '@/lib/mobile/types';
import { bucketClaims, claimTabOptions, type ClaimTab } from './_lib/claimsList';
import ClaimsListBody from './_components/ClaimsListBody';

// ── Query key factory ─────────────────────────────────────────────────────────

const CLAIMS_QUERY_KEY = ['mobile-claims'] as const;

/** Claims still on this phone (queued offline) — not in the server list yet. */
function QueuedClaimsNotice({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p role="status" className="chip-warning rounded-md px-3 py-2 text-mobile-support">
      {count} {count === 1 ? 'claim is' : 'claims are'} {WORK_STATUS['saved-on-phone'].label.toLowerCase()} — waiting to
      send.{' '}
      <Link href="/m/sync" className="interactive font-semibold underline underline-offset-2">
        Open Sync
      </Link>
    </p>
  );
}

function PlusIcon() {
  return (
    <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  );
}

interface ClaimsToolbarProps {
  total: number | undefined;
  queuedClaims: number;
  buckets: ReturnType<typeof bucketClaims> | null;
  tab: ClaimTab;
  onTab: (tab: ClaimTab) => void;
  onNewClaim: () => void;
}

/** Count + sync state, New claim, claims still on the phone, and the status tabs. */
function ClaimsToolbar({ total, queuedClaims, buckets, tab, onTab, onNewClaim }: ClaimsToolbarProps) {
  return (
    <div className="flex flex-col gap-3 px-4 pb-3 pt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-mobile-support text-neutral-600">
          {total == null ? 'Checking claims…' : `${total} ${total === 1 ? 'claim' : 'claims'} on record`}
        </p>
        <SyncIndicator />
      </div>
      <Button size="lg" className="w-full text-mobile-body font-semibold" onClick={onNewClaim} icon={<PlusIcon />}>
        New claim
      </Button>
      <QueuedClaimsNotice count={queuedClaims} />
      <SegmentedTabs options={claimTabOptions(buckets)} value={tab} onChange={onTab} label="Claim status" />
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * "My Claims" — the customer claims this mobile user raised, split by the
 * office's decision: Pending (submitted, not yet decided) / Approved /
 * Rejected. Claims still queued on this phone are called out separately —
 * they are not submitted until they send. "+ New claim" opens /m/claims/new.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function MyClaimsPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const { online, items } = useOfflineQueue();
  const [tab, setTab] = useState<ClaimTab>('pending');

  const query = useQuery<CustomerClaimDto[], Error>({
    queryKey: CLAIMS_QUERY_KEY,
    queryFn: ({ signal }) =>
      mobileApi.get<CustomerClaimDto[]>('/api/mobile/customer-claims', signal),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });
  const { data: claims, isLoading, isFetching, isError, error, refetch } = query;

  const buckets = useMemo(() => (claims ? bucketClaims(claims) : null), [claims]);
  const queuedClaims = items.filter((i) => i.kind === 'customer-claim').length;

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

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="My Claims"
        actions={
          <>
            <MobileHeaderAction onClick={() => void refetch()} disabled={isFetching} label="Refresh claims">
              <RefreshIcon spinning={isFetching && !isLoading} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      <ClaimsToolbar
        total={claims?.length}
        queuedClaims={queuedClaims}
        buckets={buckets}
        tab={tab}
        onTab={setTab}
        onNewClaim={handleNewClaim}
      />

      <ClaimsListBody
        query={query}
        visible={buckets ? buckets[tab] : []}
        tab={tab}
        online={online}
        onNewClaim={handleNewClaim}
      />
    </div>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function LogoutIcon() {
  return (
    <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
      />
    </svg>
  );
}
