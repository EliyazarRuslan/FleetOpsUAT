'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { VoucherRow, VoucherCard } from './VoucherRow';
import type { Voucher } from './types';
import type { ListPhase } from './listPhase';

interface ListActions {
  busy: boolean;
  canDo: (action: string) => boolean;
  onSend: (v: Voucher) => void;
  onRedeem: (v: Voucher) => void;
  onVoid: (v: Voucher) => void;
}

interface Props extends ListActions {
  phase: ListPhase;
  error: unknown;
  onRetry: () => void;
  vouchers: Voucher[];
  total: number;
  hasFilters: boolean;
  canIssue: boolean;
  onIssue: () => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Failed to load vouchers';
}

function emptyDescription(hasFilters: boolean): string {
  return hasFilters
    ? 'No vouchers match the current filters.'
    : 'Issue a recovery or exchange voucher to get started.';
}

function VoucherList({
  vouchers,
  total,
  busy,
  canDo,
  onSend,
  onRedeem,
  onVoid,
}: ListActions & { vouchers: Voucher[]; total: number }) {
  return (
    <>
      {/* Desktop */}
      <div className="crm-list-table hidden md:block bg-surface-raised rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className="label-th px-4 py-3 text-left">Voucher</th>
                <th className="label-th px-4 py-3 text-left">Type</th>
                <th className="label-th px-4 py-3 text-left">Status</th>
                <th className="label-th px-4 py-3 text-left">Customer</th>
                <th className="label-th px-4 py-3 text-left">Vehicle</th>
                <th className="label-th px-4 py-3 text-left">Amount</th>
                <th className="label-th px-4 py-3 text-left">Issued</th>
                <th className="label-th px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {vouchers.map((v) => (
                <VoucherRow
                  key={v.id}
                  voucher={v}
                  busy={busy}
                  canDo={canDo}
                  onSend={() => onSend(v)}
                  onRedeem={() => onRedeem(v)}
                  onVoid={() => onVoid(v)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile */}
      <div className="md:hidden space-y-3">
        {vouchers.map((v) => (
          <VoucherCard
            key={v.id}
            voucher={v}
            busy={busy}
            canDo={canDo}
            onSend={() => onSend(v)}
            onRedeem={() => onRedeem(v)}
            onVoid={() => onVoid(v)}
          />
        ))}
      </div>

      <p className="text-xs text-neutral-400 px-1">{total} voucher{total === 1 ? '' : 's'}</p>
    </>
  );
}

/** Loading / error / empty / list gate for the vouchers register. */
export default function VoucherListSection({
  phase,
  error,
  onRetry,
  vouchers,
  total,
  hasFilters,
  canIssue,
  onIssue,
  ...actions
}: Props) {
  if (phase === 'loading') return <SkeletonTable rows={8} cols={7} />;
  if (phase === 'error') {
    return (
      <ErrorInlineAlert
        message={errorMessage(error)}
        action={
          <Button variant="ghost" size="sm" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    );
  }
  if (vouchers.length === 0) {
    return (
      <EmptyState
        title="No vouchers yet"
        description={emptyDescription(hasFilters)}
        action={canIssue ? <Button onClick={onIssue}>+ Issue Voucher</Button> : undefined}
      />
    );
  }
  return <VoucherList vouchers={vouchers} total={total} {...actions} />;
}
