'use client';

import Button from '@/components/ui/Button';
import QueryState from '@/components/ui/QueryState';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { IntakeRow, IntakeCard } from './IntakeRow';
import type { Intake } from './types';

const COLUMNS = [
  'Received',
  'Channel',
  'Customer',
  'Vehicle',
  'Classification',
  'Status',
  'Notes',
  'Actions',
] as const;

/** Per-row props shared by the desktop row and the mobile card. */
export interface IntakeRowActions {
  intake: Intake;
  busy: boolean;
  onClassify: () => void;
  onRoute: () => void;
  onCloseIntake: () => void;
}

interface IntakeListSectionProps {
  intakes: Intake[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onCreate: () => void;
  rowProps: (intake: Intake) => IntakeRowActions;
}

/**
 * Loading / error / empty / list states for the call-intakes page.
 * Desktop renders a table, mobile renders stacked cards; both share `rowProps`.
 */
export default function IntakeListSection({
  intakes,
  total,
  isLoading,
  isError,
  error,
  onRetry,
  onCreate,
  rowProps,
}: IntakeListSectionProps) {
  return (
    <QueryState
      what="intakes"
      query={{ isPending: isLoading, isError, error, refetch: onRetry }}
      hasData={intakes.length > 0}
      skeleton={<SkeletonTable rows={8} cols={8} />}
      isEmpty={intakes.length === 0}
      empty={{
        title: 'No intakes',
        description: 'No customer intakes match the current filters.',
        action: <Button onClick={onCreate}>+ New intake</Button>,
      }}
    >
      {/* Desktop */}
      <div className="crm-list-table hidden md:block bg-surface-raised rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                {COLUMNS.map((label) => (
                  <th key={label} className="label-th px-4 py-3 text-left">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {intakes.map((intake) => (
                <IntakeRow key={intake.id} {...rowProps(intake)} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile */}
      <div className="md:hidden space-y-3">
        {intakes.map((intake) => (
          <IntakeCard key={intake.id} {...rowProps(intake)} />
        ))}
      </div>

      <p className="text-xs text-neutral-500 px-1">
        {total} intake{total === 1 ? '' : 's'}
      </p>
    </QueryState>
  );
}
