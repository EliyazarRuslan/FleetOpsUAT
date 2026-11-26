'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import { formatCheckedAt } from '@/lib/mobile/format';
import { listState, staleNotice, type ListFacts } from '@/lib/mobile/listState';
import type { CustomerClaimDto } from '@/lib/mobile/types';
import { CLAIM_EMPTY, CLAIM_LIST_COPY, type ClaimTab } from '../_lib/claimsList';
import ClaimCard from './ClaimCard';

interface ClaimsListBodyProps {
  query: UseQueryResult<CustomerClaimDto[], Error>;
  visible: CustomerClaimDto[];
  tab: ClaimTab;
  online: boolean;
  onNewClaim: () => void;
}

function emptyCopy(state: 'error' | 'offline-empty' | 'empty', tab: ClaimTab) {
  if (state === 'error') return CLAIM_LIST_COPY.error;
  if (state === 'offline-empty') return CLAIM_LIST_COPY.offlineEmpty;
  return CLAIM_EMPTY[tab];
}

/** Claims for the selected tab, with honest loading / error / offline / empty states. */
export default function ClaimsListBody({ query, visible, tab, online, onNewClaim }: ClaimsListBodyProps) {
  const facts: ListFacts = { isLoading: query.isLoading, isError: query.isError, online, count: visible.length };
  const state = listState(facts);

  if (state === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state !== 'list') {
    const copy = emptyCopy(state, tab);
    return (
      <MobileEmptyState
        tone={state === 'error' ? 'error' : 'neutral'}
        title={copy.title}
        description={copy.description}
        checkedAt={query.dataUpdatedAt || null}
        secondary={state === 'empty' ? { label: 'New claim', onClick: onNewClaim } : { label: 'Open Sync', href: '/m/sync' }}
        action={
          <Button variant="command" size="lg" className="text-mobile-body" onClick={() => void query.refetch()}>
            {state === 'error' ? 'Try again' : 'Refresh'}
          </Button>
        }
      />
    );
  }
  const stale = staleNotice(facts, 'claims');
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-1">
      {stale && (
        <p role="status" className="chip-warning rounded-md px-3 py-2 text-mobile-support">
          {stale} {formatCheckedAt(query.dataUpdatedAt)}
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start p-0">
        {visible.map((claim) => (
          <li key={claim.id}>
            <ClaimCard claim={claim} />
          </li>
        ))}
      </ul>
    </div>
  );
}
