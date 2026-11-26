'use client';

import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import VoucherRow from '@/components/mobile/VoucherRow';
import { formatCheckedAt } from '@/lib/mobile/format';
import { listState, staleNotice, type ListFacts, type ListState } from '@/lib/mobile/listState';
import type { VoucherDto } from '@/lib/mobile/types';

interface VoucherListBodyProps {
  vouchers: VoucherDto[] | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | undefined;
  online: boolean;
  dataUpdatedAt: number;
  filtered: boolean;
  queryKey: readonly unknown[];
  onRetry: () => void;
  onRowError: (message: string) => void;
}

function emptyCopy(state: Exclude<ListState, 'loading'>, filtered: boolean, errorMessage?: string) {
  if (state === 'error') return { title: "Couldn't load vouchers", description: errorMessage ?? 'Check your signal and try again.' };
  if (state === 'offline-empty') return { title: "You're offline", description: 'Vouchers can be checked once you are back online.' };
  return filtered
    ? { title: 'No vouchers match', description: 'Try All types or All statuses.' }
    : { title: 'No vouchers yet', description: 'Recovery and exchange vouchers issued to customers appear here.' };
}

/** Voucher list with honest loading / error / offline / empty states and a stale notice. */
export default function VoucherListBody(p: VoucherListBodyProps) {
  const facts: ListFacts = { isLoading: p.isLoading, isError: p.isError, online: p.online, count: p.vouchers?.length ?? 0 };
  const state = listState(facts);
  if (state === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state !== 'list' || !p.vouchers) {
    const copy = emptyCopy(state, p.filtered, p.errorMessage);
    return (
      <MobileEmptyState
        tone={state === 'error' ? 'error' : 'neutral'}
        title={copy.title}
        description={copy.description}
        checkedAt={p.dataUpdatedAt || null}
        action={
          <Button variant="command" size="lg" className="text-mobile-body" onClick={p.onRetry}>
            {state === 'error' ? 'Try again' : 'Refresh'}
          </Button>
        }
      />
    );
  }
  const stale = staleNotice(facts, 'vouchers');
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-1">
      {stale && (
        <p role="status" className="chip-warning rounded-md px-3 py-2 text-mobile-support">
          {stale} {formatCheckedAt(p.dataUpdatedAt)}
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start p-0">
        {p.vouchers.map((v) => (
          <li key={v.id}>
            <VoucherRow voucher={v} queryKey={p.queryKey} onError={p.onRowError} />
          </li>
        ))}
      </ul>
    </div>
  );
}
