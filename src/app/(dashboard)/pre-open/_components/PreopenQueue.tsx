'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import SearchNoMatches from '@/components/ui/SearchNoMatches';
import Select from '@/components/ui/Select';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import { CHECK_STATUSES, type CheckStatus } from '@/lib/preopen/types';
import type { PreopenListPage } from '../_lib/api';
import { STATUS_LABEL } from '../_lib/format';
import { SEARCH_MAX, type PreopenPageState, type PreopenTab } from '../_lib/urlState';
import PreopenList from './PreopenList';

interface PreopenQueueProps {
  state: PreopenPageState;
  list: UseQueryResult<PreopenListPage>;
  onState: (next: PreopenPageState) => void;
}

const EMPTY: Readonly<Record<PreopenTab, { title: string; description: string }>> = {
  prep: {
    title: 'Nothing in prep',
    description: 'Signed pre-open checks from the phone, and checks a QC Lead sent back, appear here with their prep actions.',
  },
  qc: { title: 'Nothing waiting for QC', description: 'A check moves here once every prep action is done or waived.' },
  all: { title: 'No pre-open checks yet', description: 'Field staff file a pre-open check on the phone (voucher "Pre-open check").' },
};

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...CHECK_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
];

const statusOf = (raw: string): CheckStatus | null =>
  (CHECK_STATUSES as readonly string[]).includes(raw) ? (raw as CheckStatus) : null;

function Toolbar({ state, onState, search }: Omit<PreopenQueueProps, 'list'> & { search: ReturnType<typeof useSearchQuery> }) {
  return (
    <div data-toolbar className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
      <SearchInput
        type="search"
        aria-label="Search plate or ref"
        placeholder="Search plate or ref"
        className="w-full sm:w-72"
        maxLength={SEARCH_MAX}
        value={search.input}
        onChange={(e) => search.onChange(e.target.value)}
        onClear={search.clear}
      />
      {state.tab === 'all' && (
        <Select
          facet
          aria-label="Status"
          selectSize="sm"
          className="w-full sm:w-52"
          options={STATUS_OPTIONS}
          value={state.status ?? ''}
          onChange={(e) => onState({ ...state, status: statusOf(e.target.value), page: 1 })}
        />
      )}
    </div>
  );
}

function Empty({ state, search }: { state: PreopenPageState; search: ReturnType<typeof useSearchQuery> }) {
  if (state.q) return <SearchNoMatches noun="pre-open checks" query={search.input || state.q} onClear={search.clear} bare={false} />;
  if (state.tab === 'all' && state.status) {
    return <EmptyState title={`No checks are ${STATUS_LABEL[state.status].toLowerCase()}`} description="Pick All statuses to see every check." />;
  }
  const empty = EMPTY[state.tab];
  return <EmptyState title={empty.title} description={empty.description} />;
}

/**
 * One /pre-open queue (Prep, QC or All): search (debounced into ?q=), the
 * status filter on All, then the checks table / cards with paging. Opening a
 * check sets ?check=<id>, which mounts the drawer.
 */
export default function PreopenQueue({ state, list, onState }: PreopenQueueProps) {
  const search = useSearchQuery({ initial: state.q, onCommit: (q) => onState({ ...state, q, page: 1 }) });
  const { data, isLoading, isError, error, refetch } = list;
  const pageCount = data ? Math.ceil(data.total / data.pageSize) : 0;

  return (
    <div className="flex flex-col gap-3">
      <Toolbar state={state} onState={onState} search={search} />
      {isError && !data && <ErrorState what="pre-open checks" error={error} onRetry={refetch} />}
      {!isLoading && data && data.rows.length === 0 && <Empty state={state} search={search} />}
      {(isLoading || (data && data.rows.length > 0)) && (
        <section aria-label="Pre-open checks" aria-busy={isLoading} className="card overflow-hidden p-0">
          <PreopenList
            rows={data?.rows ?? []}
            loading={isLoading && !data}
            selectedId={state.check}
            onOpen={(row) => onState({ ...state, check: row.id })}
          />
          {data && (
            <Pagination page={state.page} pageCount={pageCount} onPage={(page) => onState({ ...state, page })} total={data.total} pageSize={data.pageSize} noun="check" />
          )}
        </section>
      )}
    </div>
  );
}
