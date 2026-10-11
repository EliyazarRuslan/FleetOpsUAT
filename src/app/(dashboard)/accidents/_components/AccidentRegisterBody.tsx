'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import GroupedAccidentTable from '@/components/accidents/GroupedAccidentTable';
import type { AccidentRow, AccidentSave } from '@/components/accidents/types';
import type { AccidentAction, AccidentRegister } from '@/lib/accidentCases';
import AccidentsLoadingSkeleton from './AccidentsLoadingSkeleton';
import type { RegisterPhase } from './registerPhase';

interface Props {
  phase: RegisterPhase;
  rows: AccidentRow[];
  hasActiveFilters: boolean;
  onRetry: () => void;
  onClearFilters: () => void;
  register: AccidentRegister;
  /** Tab + search + filters — resets table paging when it changes. */
  resetKey: string;
  onSave: AccidentSave;
  onAction: (id: string, action: AccidentAction) => Promise<void>;
  canEdit: (field: string) => boolean;
  canDo: (action: string) => boolean;
}

function EmptyRegister({ hasActiveFilters, onClearFilters }: Pick<Props, 'hasActiveFilters' | 'onClearFilters'>) {
  if (hasActiveFilters) {
    return (
      <EmptyState
        title="No accident cases match your filters"
        description="Try a different search or clear the active filters."
        action={
          <Button variant="secondary" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      title="No accident cases in this register yet"
      description="Log an accident or run the accident-cases import to populate it."
    />
  );
}

/** Error / loading / empty / table gate for one accident register tab. */
export default function AccidentRegisterBody({
  phase,
  rows,
  hasActiveFilters,
  onRetry,
  onClearFilters,
  register,
  resetKey,
  onSave,
  onAction,
  canEdit,
  canDo,
}: Props) {
  if (phase === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load accident cases"
        description="Something went wrong while fetching the accident register."
        action={
          <Button variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    );
  }
  if (phase === 'loading') return <AccidentsLoadingSkeleton />;
  if (rows.length === 0) {
    return <EmptyRegister hasActiveFilters={hasActiveFilters} onClearFilters={onClearFilters} />;
  }
  return (
    <GroupedAccidentTable rows={rows} register={register} resetKey={resetKey} onSave={onSave} onAction={onAction} canEdit={canEdit} canDo={canDo} />
  );
}
