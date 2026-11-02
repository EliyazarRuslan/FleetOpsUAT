'use client';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import ChargesTable from './ChargesTable';
import ReasonDialog from './ReasonDialog';
import type { ChargeFilters } from './useChargeFilters';
import {
  CATEGORY_OPTIONS,
  STATUS_OPTIONS,
  type ChargeStatus,
  type CustomerCharge,
} from './types';

/* ------------------------------------------------------------------ *
 * Stat strip — DRAFT / SENT / PAID this month / WAIVED+DISPUTED this month.
 * ------------------------------------------------------------------ */

export interface ChargeStats {
  draft: number;
  sent: number;
  paidThisMonth: number;
  exceptionsThisMonth: number;
}

export function ChargeStatCards({ stats }: { stats: ChargeStats }) {
  return (
    <div className="signature-stats grid grid-cols-2 md:grid-cols-4 gap-4">
      <StatCard
        title="Drafts"
        value={stats.draft}
        icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
        color="blue"
      />
      <StatCard
        title="Sent"
        value={stats.sent}
        icon="M3 8l7.89 5.26a2 2 0 002.22 0L21 8m-9 13H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"
        color="orange"
      />
      <StatCard
        title="Paid (this month)"
        value={stats.paidThisMonth}
        icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        color="green"
      />
      <StatCard
        title="Waived / Disputed"
        value={stats.exceptionsThisMonth}
        icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
        color="red"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Filter bar
 * ------------------------------------------------------------------ */

export function ChargeFilterBar({ f }: { f: ChargeFilters }) {
  return (
    <div className="flex flex-wrap gap-2 items-end">
      <Select
        value={f.status}
        onChange={(e) => f.setStatus(e.target.value as ChargeStatus | '')}
        options={STATUS_OPTIONS.map((s) => ({ label: s.label, value: s.value }))}
        className="w-40"
      />
      <Select
        value={f.category}
        onChange={(e) => f.setCategory(e.target.value)}
        options={[
          { label: 'All Categories', value: '' },
          ...CATEGORY_OPTIONS.map((c) => ({ label: c.label, value: c.value })),
        ]}
        className="w-56"
      />
      <Input
        value={f.customerCode}
        onChange={(e) => f.setCustomerCode(e.target.value)}
        placeholder="Customer code…"
        className="w-44"
        aria-label="Filter by customer code"
      />
      <Input
        type="date"
        value={f.from}
        onChange={(e) => f.setFrom(e.target.value)}
        className="w-40"
        aria-label="From date"
      />
      <Input
        type="date"
        value={f.to}
        onChange={(e) => f.setTo(e.target.value)}
        className="w-40"
        aria-label="To date"
      />
      {f.hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={f.clear}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * List region — error alert + skeleton / empty / table.
 * ------------------------------------------------------------------ */

export interface ChargesQueryState {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

export function ChargesListSection({
  query: { isPending, isError, error, refetch },
  charges,
  hasFilters,
  busy,
  canDo,
  onNew,
  onEdit,
  onSend,
  onMarkPaid,
  onWaive,
  onDispute,
}: {
  query: ChargesQueryState;
  charges: CustomerCharge[];
  hasFilters: boolean;
  busy: boolean;
  canDo: (action: string) => boolean;
  /** Present only when the user may create charges — drives the empty-state CTA. */
  onNew?: () => void;
  onEdit: (c: CustomerCharge) => void;
  onSend: (c: CustomerCharge) => void;
  onMarkPaid: (c: CustomerCharge) => void;
  onWaive: (c: CustomerCharge) => void;
  onDispute: (c: CustomerCharge) => void;
}) {
  return (
    <>
      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load customer charges'}
          action={<Button variant="ghost" size="compact" onClick={() => refetch()}>Retry</Button>}
        />
      )}

      {isPending ? (
        <SkeletonTable rows={8} cols={9} />
      ) : charges.length === 0 ? (
        <EmptyState
          title="No customer charges"
          description={hasFilters
            ? 'No charges match the current filters.'
            : 'Create the first charge to start billing customers for claims, passthroughs, or misc costs.'}
          action={
            onNew ? (
              <Button onClick={onNew}>
                + New Charge
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ChargesTable
          charges={charges}
          busy={busy}
          canDo={canDo}
          onEdit={onEdit}
          onSend={onSend}
          onMarkPaid={onMarkPaid}
          onWaive={onWaive}
          onDispute={onDispute}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Waive / Dispute reason dialog
 * ------------------------------------------------------------------ */

export type ReasonAction = 'WAIVE' | 'DISPUTE';

export interface ReasonTarget {
  charge: CustomerCharge;
  action: ReasonAction;
}

export function ChargeReasonDialog({
  target,
  pending,
  onClose,
  onSubmit,
}: {
  target: ReasonTarget | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const isWaive = target?.action === 'WAIVE';
  return (
    <ReasonDialog
      open={target !== null}
      title={isWaive ? 'Waive charge' : 'Dispute charge'}
      description={
        isWaive
          ? 'Provide a reason for waiving this charge. This is a terminal status.'
          : 'Provide a reason for disputing this charge.'
      }
      submitLabel={isWaive ? 'Waive' : 'Dispute'}
      destructive={isWaive}
      pending={pending}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
}
