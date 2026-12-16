'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import SearchInput from '@/components/ui/SearchInput';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import TablePager from '@/components/ui/TablePager';
import { toast } from '@/components/ui/Toast';
import { jobCountLabel } from './_lib/format';
import type { CompletedRecovery, CompletedRecoveryResponse } from './_lib/types';
import { RecoveryCards, RecoveryTable } from './_components/RecoveryRows';
import CompletedCaseDrawer from './_components/CompletedCaseDrawer';

/** Server page size for /api/recoveries/completed. */
const PAGE_SIZE = 100;

/** List filters — the export link sends the same ones so the file matches the list. */
interface Filters {
  q: string;
  from: string;
  to: string;
}

const NO_FILTERS: Filters = { q: '', from: '', to: '' };

async function fetchCompleted(filters: Filters, page: number): Promise<CompletedRecoveryResponse> {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  const res = await fetch(`/api/recoveries/completed?${params.toString()}`);
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as CompletedRecoveryResponse;
    throw new Error(failed.error ?? 'Failed to load');
  }
  const body = (await res.json().catch(() => ({}))) as CompletedRecoveryResponse;
  if (!body.success) throw new Error(body.error ?? 'Failed to load');
  return body;
}

async function reopenJob(id: string): Promise<void> {
  const res = await fetch('/api/detailing', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, status: 'PENDING' }),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error ?? 'Reopen failed');
  }
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!body.success) throw new Error(body.error ?? 'Reopen failed');
}

function useReopen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reopenJob,
    onSuccess: () => {
      toast.success('Job reopened — back on the Command Center board');
      void queryClient.invalidateQueries({ queryKey: ['recovery-completed'] });
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Reopen failed'),
  });
}

interface ResultsProps {
  rows: readonly CompletedRecovery[];
  searching: boolean;
  onReopen: (id: string) => void;
  reopening: boolean;
}

function Results({ rows, searching, onReopen, reopening }: ResultsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (rows.length === 0) {
    return (
      <EmptyState
        bare
        title="No completed recoveries"
        description={searching ? 'Nothing matches these filters.' : 'Completed recovery jobs will appear here.'}
      />
    );
  }
  const props = { rows, openId, onOpen: setOpenId };
  return (
    <>
      <RecoveryCards {...props} />
      <RecoveryTable {...props} />
      <CompletedCaseDrawer row={rows.find((r) => r.id === openId) ?? null} onClose={() => setOpenId(null)} onReopen={onReopen} reopening={reopening} />
    </>
  );
}

interface SearchBox {
  input: string;
  onChange: (text: string) => void;
  clear: () => void;
}

function FilterBar({ filters, search, onChange }: { filters: Filters; search: SearchBox; onChange: (next: Filters) => void }) {
  return (
    <div data-toolbar className="card flex flex-wrap items-end gap-3 p-3">
      <SearchInput
        inputSize="md"
        value={search.input}
        onChange={(e) => search.onChange(e.target.value)}
        onClear={search.clear}
        placeholder="Search vehicle, job ref, company, SRT, workshop…"
        aria-label="Search completed recoveries"
        className="w-full sm:w-80"
      />
      <Input
        id="recovery-completed-from"
        label="Completed from"
        type="date"
        value={filters.from}
        max={filters.to || undefined}
        onChange={(e) => onChange({ ...filters, from: e.target.value })}
        className="w-full sm:w-44"
      />
      <Input
        id="recovery-completed-to"
        label="To"
        type="date"
        value={filters.to}
        min={filters.from || undefined}
        onChange={(e) => onChange({ ...filters, to: e.target.value })}
        className="w-full sm:w-44"
      />
    </div>
  );
}

/**
 * Recovery Completed — archive of finished recovery/breakdown jobs (planner
 * BREAKDOWN lane, status COMPLETED). Rows move here from the Command Center
 * board the moment the SRT completes them; Reopen sends one back.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function RecoveryCompletedPage() {
  const [dates, setDates] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  // A new search starts back on page 1.
  const search = useSearchQuery({ delay: 350, onCommit: () => setPage(1) });
  const filters: Filters = { ...dates, q: search.query };
  const reopen = useReopen();
  const { canDo } = useModulePermissions('recovery-completed');
  const canExport = canDo('export');

  const { data, isLoading, isError, error, refetch } = useQuery<CompletedRecoveryResponse, Error>({
    queryKey: ['recovery-completed', filters, page],
    queryFn: () => fetchCompleted(filters, page),
  });

  const meta = data?.meta;
  const filtered = Boolean(filters.q.trim() || filters.from || filters.to);

  return (
    <Page>
      <PageHeader
        title="Recovery Completed"
        description={isLoading ? 'Loading…' : jobCountLabel(meta?.total ?? 0)}
        actions={
          <ExportButton
            loadedCount={data?.data?.length}
            totalCount={meta?.total}
            items={[{ type: 'recovery-completed', label: 'Completed recovery jobs', params: { ...filters } }]}
            rowCount={meta?.total}
            disabled={!canExport}
            title={canExport ? undefined : 'Not permitted for your role'}
          />
        }
      />

      <FilterBar
        filters={filters}
        search={search}
        onChange={(next) => {
          setDates(next);
          setPage(1);
        }}
      />

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      ) : isError ? (
        <ErrorState bare what="completed recovery jobs" error={error} onRetry={() => refetch()} />
      ) : (
        <div>
          <Results
            // Remount on a new page/search so an open row doesn't linger.
            key={`${filters.q}|${filters.from}|${filters.to}|${page}`}
            rows={data?.data ?? []}
            searching={filtered}
            onReopen={(id) => reopen.mutate(id)}
            reopening={reopen.isPending}
          />
          {meta && (
            <TablePager
              page={meta.page}
              pageCount={meta.totalPages}
              onPage={setPage}
              total={meta.total}
              pageSize={meta.limit}
              label="jobs"
            />
          )}
        </div>
      )}
    </Page>
  );
}
