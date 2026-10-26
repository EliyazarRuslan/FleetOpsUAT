'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useOpenAssessment } from '../../_lib/assessment/api';
import type { AssessListPage, AssessListRow } from '../../_lib/assessment/types';
import type { AssessState } from '../../_lib/assessment/urlState';
import AssessmentList from './AssessmentList';

interface AssessmentQueueProps {
  state: AssessState;
  list: UseQueryResult<AssessListPage>;
  canAssess: boolean;
  onState: (next: AssessState) => void;
}

const SCOPE_OPTIONS = [
  { value: 'open', label: 'Open (draft, needs manager, ready)' },
  { value: 'all', label: 'All assessments' },
];

const EMPTY: Record<AssessState['tab'], { title: string; description: string }> = {
  checks: { title: '', description: '' },
  'to-assess': {
    title: 'Nothing to assess',
    description: 'Signed close-rental check-ins with new damage, a fuel shortfall, cleaning or missing items appear here.',
  },
  'needs-manager': { title: 'No raises waiting', description: 'Assessments priced above the rate card wait here for a manager.' },
  assessments: { title: 'No assessments yet', description: 'Open a check-in from "To assess" to start one.' },
};

/** Opening a row: an existing assessment opens straight away; a check-in is opened (created) first. */
function useOpenRow(state: AssessState, canAssess: boolean, onState: (next: AssessState) => void) {
  const open = useOpenAssessment();
  const openRow = (row: AssessListRow) => {
    if (row.assessment) {
      onState({ ...state, assessmentId: row.assessment.id });
      return;
    }
    if (!canAssess) return;
    open.mutate(row.conditionId, {
      onSuccess: (view) => {
        if (view.status === 'NO_CHARGE') toast.info(`${view.ref}: nothing billable — closed as no charge`);
        onState({ ...state, assessmentId: view.id });
      },
      onError: (error) => toast.error(plainErrorMessage(error)),
    });
  };
  return { openRow, openingId: open.isPending ? open.variables ?? null : null };
}

export default function AssessmentQueue({ state, list, canAssess, onState }: AssessmentQueueProps) {
  const { openRow, openingId } = useOpenRow(state, canAssess, onState);
  const { data, isLoading, isError, error, refetch } = list;
  const pageCount = data ? Math.ceil(data.total / data.pageSize) : 0;
  const empty = EMPTY[state.tab];

  return (
    <div className="flex flex-col gap-3">
      {state.tab === 'assessments' && (
        <Select
          aria-label="Which assessments"
          className="w-full sm:w-72"
          options={SCOPE_OPTIONS}
          value={state.scope}
          onChange={(e) => onState({ ...state, scope: e.target.value === 'all' ? 'all' : 'open', page: 1 })}
        />
      )}
      {isError && !data && <ErrorState what="assessments" error={error} onRetry={refetch} />}
      {!isLoading && data && data.rows.length === 0 && <EmptyState title={empty.title} description={empty.description} />}
      {(isLoading || (data && data.rows.length > 0)) && (
        <section aria-label="Assessments" aria-busy={isLoading} className="card overflow-hidden p-0">
          <AssessmentList
            rows={data?.rows ?? []}
            loading={isLoading && !data}
            selectedId={state.assessmentId}
            openingId={openingId}
            canOpenNew={canAssess}
            onOpen={openRow}
          />
          {data && (
            <Pagination page={state.page} pageCount={pageCount} onPage={(page) => onState({ ...state, page })} total={data.total} pageSize={data.pageSize} noun="check-in" />
          )}
        </section>
      )}
    </div>
  );
}
