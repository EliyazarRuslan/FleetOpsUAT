'use client';

import { FOCUS_RING } from '@/components/ui/controlStates';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';

/* ------------------------------------------------------------------ *
 * Pieces of the "Add approved claims" flow on a DRAFT bill:
 * collapsed prompt, the claim pick-list (with load states), and the
 * confirm footer. Selection state lives in AddClaimsSection.
 * ------------------------------------------------------------------ */

export interface PickableClaim {
  id: string;
  claimRef: string;
  category: string;
  amount: number;
  description: string;
  customerCode: string;
  customerName: string;
}

const NOT_PERMITTED = 'Not permitted for your role';

export function AddClaimsCollapsed({
  canDo,
  onOpen,
}: {
  canDo: (action: string) => boolean;
  onOpen: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-neutral-500">Pull in more approved claims, then submit for approval.</p>
      <Button
        variant="command"
        size="sm"
        onClick={onOpen}
        disabled={!canDo('add-lines')}
        title={canDo('add-lines') ? undefined : NOT_PERMITTED}
      >
        + Add approved claims
      </Button>
    </div>
  );
}

/** Skeleton / error / empty / list — `children` is the confirm footer, shown with the list. */
export function ClaimsPickList({
  pending,
  isError,
  error,
  refetch,
  claims,
  selected,
  onToggle,
  children,
}: {
  pending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  claims: PickableClaim[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  if (pending) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm text-[var(--status-danger-fg)]">
        <span>{error instanceof Error ? error.message : 'Failed to load claims'}</span>
        <Button variant="ghost" size="compact" onClick={() => refetch()}>Retry</Button>
      </div>
    );
  }
  if (claims.length === 0) {
    return <p className="text-sm text-neutral-500 py-1">No further approved claims available.</p>;
  }
  return (
    <>
      <ul className="max-h-56 space-y-1.5 overflow-y-auto">
        {claims.map((claim) => (
          <ClaimPickRow key={claim.id} claim={claim} checked={selected.has(claim.id)} onToggle={onToggle} />
        ))}
      </ul>
      {children}
    </>
  );
}

function ClaimPickRow({
  claim,
  checked,
  onToggle,
}: {
  claim: PickableClaim;
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <li>
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-neutral-200/70 bg-surface-raised px-3 py-2 hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] transition-colors">
        <span className="flex min-w-0 items-center gap-2.5">
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(claim.id)}
            className={`size-4 shrink-0 rounded border-neutral-300 text-[var(--color-primary)] ${FOCUS_RING}`}
            aria-label={`Select claim ${claim.claimRef}`}
          />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="font-bold text-primary-accessible text-sm">{claim.claimRef}</span>
              <StatusBadge tone="neutral" size="sm">{claim.category}</StatusBadge>
            </span>
            <span className="block truncate text-xs text-neutral-500 mt-0.5">{claim.description || '—'}</span>
          </span>
        </span>
        <span className="shrink-0 font-semibold text-ink tabular-nums text-sm">{formatCurrency(claim.amount)}</span>
      </label>
    </li>
  );
}

export function AddClaimsFooter({
  count,
  adding,
  canDo,
  onCancel,
  onConfirm,
}: {
  count: number;
  adding: boolean;
  canDo: (action: string) => boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-3 flex items-center justify-end gap-2">
      <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
      <Button
        size="sm"
        onClick={onConfirm}
        loading={adding}
        disabled={count === 0 || !canDo('add-lines')}
        title={canDo('add-lines') ? undefined : NOT_PERMITTED}
      >
        Add {count > 0 ? `${count} ` : ''}claim{count === 1 ? '' : 's'}
      </Button>
    </div>
  );
}
