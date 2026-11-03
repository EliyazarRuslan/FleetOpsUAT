'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { FollowUpRow, FollowUpCard } from './FollowUpRow';
import type { FollowUp } from './types';
import type { ListPhase } from './listPhase';

interface ListActions {
  busy: boolean;
  onEdit: (f: FollowUp) => void;
  onDone: (f: FollowUp) => void;
  onCancel: (f: FollowUp) => void;
}

interface Props extends ListActions {
  phase: ListPhase;
  error: unknown;
  onRetry: () => void;
  followUps: FollowUp[];
  total: number;
  /** True on the "Done" scope — switches the empty-state copy. */
  showingDone: boolean;
  onCreate: () => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Failed to load follow-ups';
}

function emptyDescription(showingDone: boolean): string {
  return showingDone
    ? 'No completed follow-ups match the current filters.'
    : 'You have no open follow-ups right now.';
}

function FollowUpList({
  followUps,
  total,
  busy,
  onEdit,
  onDone,
  onCancel,
}: ListActions & { followUps: FollowUp[]; total: number }) {
  return (
    <>
      {/* Desktop */}
      <div className="crm-list-table hidden md:block bg-surface-raised rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className="label-th px-4 py-3 text-left">Due</th>
                <th className="label-th px-4 py-3 text-left">Reason</th>
                <th className="label-th px-4 py-3 text-left">Customer / Code</th>
                <th className="label-th px-4 py-3 text-left">Linked</th>
                <th className="label-th px-4 py-3 text-left">Assigned</th>
                <th className="label-th px-4 py-3 text-left">Notes</th>
                <th className="label-th px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {followUps.map((f) => (
                <FollowUpRow
                  key={f.id}
                  followUp={f}
                  busy={busy}
                  onEdit={() => onEdit(f)}
                  onDone={() => onDone(f)}
                  onCancel={() => onCancel(f)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile */}
      <div className="md:hidden space-y-3">
        {followUps.map((f) => (
          <FollowUpCard
            key={f.id}
            followUp={f}
            busy={busy}
            onEdit={() => onEdit(f)}
            onDone={() => onDone(f)}
            onCancel={() => onCancel(f)}
          />
        ))}
      </div>

      <p className="text-xs text-neutral-400 px-1">{total} follow-up{total === 1 ? '' : 's'}</p>
    </>
  );
}

/** Loading / error / empty / list gate for the CCE follow-ups register. */
export default function FollowUpListSection({
  phase,
  error,
  onRetry,
  followUps,
  total,
  showingDone,
  onCreate,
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
  if (followUps.length === 0) {
    return (
      <EmptyState
        title="No follow-ups"
        description={emptyDescription(showingDone)}
        action={<Button onClick={onCreate}>+ New follow-up</Button>}
      />
    );
  }
  return <FollowUpList followUps={followUps} total={total} {...actions} />;
}
