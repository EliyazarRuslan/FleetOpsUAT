'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import GroupedAccidentTable from '@/components/accidents/GroupedAccidentTable';
import type { AccidentPatch } from '@/components/accidents/useAccidentEdits';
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
  page: number;
  onPage: (page: number) => void;
  onSave: AccidentSave;
  onPatch: AccidentPatch;
  onAction: (id: string, action: AccidentAction) => Promise<void>;
  canEdit: (field: string) => boolean;
  canDo: (action: string) => boolean;
  /** Opens "Log accident"; omitted when the role may not create cases. */
  onLog?: () => void;
}

const EMPTY_COPY: Record<AccidentRegister, { title: string; description: string }> = {
  BACKLOG: { title: 'No open accident cases', description: 'Log an accident to start tracking its repair, claim and billing here.' },
  REPAIR_DONE: { title: 'No repaired cases yet', description: 'Cases appear here once their repair is marked done in the backlog.' },
};

function EmptyRegister({ hasActiveFilters, onClearFilters, register, onLog }: Pick<Props, 'hasActiveFilters' | 'onClearFilters' | 'register' | 'onLog'>) {
  if (hasActiveFilters) {
    return (
      <EmptyState
        title="No accident cases match your filters"
        description="Try a different search or clear the active filters."
        action={<Button variant="secondary" onClick={onClearFilters}>Clear filters</Button>}
      />
    );
  }
  const copy = EMPTY_COPY[register];
  return (
    <EmptyState
      title={copy.title}
      description={copy.description}
      action={onLog ? <Button variant="primary" onClick={onLog}>+ Log accident</Button> : undefined}
    />
  );
}

/** Error / loading / empty / table gate for one accident register tab. */
export default function AccidentRegisterBody({ phase, rows, hasActiveFilters, onRetry, onClearFilters, register, onLog, ...table }: Props) {
  if (phase === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load accident cases"
        description="Something went wrong while fetching the accident register."
        action={<Button variant="secondary" onClick={onRetry}>Retry</Button>}
      />
    );
  }
  if (phase === 'loading') return <AccidentsLoadingSkeleton />;
  if (rows.length === 0) {
    return <EmptyRegister hasActiveFilters={hasActiveFilters} onClearFilters={onClearFilters} register={register} onLog={onLog} />;
  }
  return <GroupedAccidentTable rows={rows} register={register} {...table} />;
}
