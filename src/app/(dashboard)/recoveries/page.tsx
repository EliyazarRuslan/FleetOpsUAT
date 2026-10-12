'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import CreateJobModal from '@/app/(dashboard)/command-center/_components/CreateJobModal';
import { todaySg } from '@/lib/sgTime';
import CaseFilters from './_components/CaseFilters';
import ClosedCases from './_components/ClosedCases';
import OpenCases from './_components/OpenCases';
import { isOpenCaseStatus, type CaseStatus } from './_lib/caseStatus';
import { caseColumnLayout, filterCases, splitCases } from './_lib/caseView';
import { useRecoveryCases, useResolveCase } from './_lib/useRecoveryCases';
import type { BreakdownCase } from './_lib/types';

/** A closed status is picked in the filter — the closed list opens by itself. */
const isClosedFilter = (status: string) => status !== '' && !isOpenCaseStatus(status as CaseStatus);

export default function RecoveriesPage() {
  // Recovery/Breakdown quick-create — same CreateJobModal flow as the planner
  // (Breakdown slot locked, CCR/SRT Job PIC), moved here so Recoveries owns it.
  const [showAddBreakdown, setShowAddBreakdown] = useState(false);
  // Client-side filters over the loaded cases (the page keeps no URL state).
  const search = useSearchQuery();
  const query = search.query;
  const [status, setStatus] = useState('');
  // Case waiting on the Close case dialog.
  const [closeTarget, setCloseTarget] = useState<BreakdownCase | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, isError, isFetching, refetch } = useRecoveryCases();
  const resolve = useResolveCase(() => setCloseTarget(null));

  const cases = data?.data ?? [];
  const { open, closed } = splitCases(cases);
  const shownOpen = filterCases(open, query, status);
  const shownClosed = filterCases(closed, query, status);
  const layout = caseColumnLayout(shownOpen);
  const closingCaseId = resolve.isPending ? resolve.variables?.id ?? null : null;

  const requestClose = (c: BreakdownCase) => { resolve.reset(); setCloseTarget(c); };
  const clearFilters = () => { search.clear(); setStatus(''); };

  return (
    <Page>
      <PageHeader
        title="Recovery & Breakdown"
        description={recoveryDescription(isLoading, isError, open.length)}
        actions={
          <Button
            variant="primary"
            onClick={() => setShowAddBreakdown(true)}
            title="Adds a recovery/breakdown job to the planner's Breakdown slot and opens a case here"
          >
            + New breakdown
          </Button>
        }
      />

      <RecoveryFeedback loadFailed={isError} hasData={Boolean(data)} retrying={isFetching} onRetry={() => void refetch()} />

      {cases.length > 0 && (
        <CaseFilters query={search.input} status={status} onQuery={search.onChange} onClearQuery={search.clear} onStatus={setStatus} uniformNote={layout.uniformNote} />
      )}

      <OpenCases
        loading={isLoading}
        loadFailed={isError}
        totalOpen={open.length}
        closedCount={closed.length}
        cases={shownOpen}
        layout={layout}
        closingCaseId={closingCaseId}
        onCloseCase={requestClose}
        onNew={() => setShowAddBreakdown(true)}
        onClearFilters={clearFilters}
      />

      <ClosedCases
        // A new search/status starts the history back on page 1.
        key={`${query}|${status}`}
        cases={shownClosed}
        meta={data?.meta ?? null}
        forceOpen={isClosedFilter(status)}
        closingCaseId={closingCaseId}
        onCloseCase={requestClose}
      />

      <ConfirmDialog
        open={closeTarget !== null}
        onClose={() => setCloseTarget(null)}
        onConfirm={({ reason }) => { if (closeTarget) resolve.mutate({ id: closeTarget.id, reason }); }}
        title={closeTarget ? `Close case · ${closeTarget.vehicle.vehicleNumber}` : 'Close case'}
        description={closeTarget ? `Close the case for ${closeTarget.vehicle.vehicleNumber}? It moves to closed cases as Resolved and the vehicle's breakdown status is cleared.` : undefined}
        confirmLabel="Close case"
        variant="warning"
        loading={resolve.isPending}
        reason={{ label: 'Reason for closing', placeholder: 'e.g. Fixed on site, towed to workshop, customer cancelled' }}
      >
        {resolve.error && (
          <p role="alert" className="text-sm text-[var(--color-danger)]">
            Could not close the case. {resolve.error.message || 'Please try again.'}
          </p>
        )}
      </ConfirmDialog>

      {/* Recovery/Breakdown quick-create — planner CreateJobModal, Breakdown
          slot locked; the POST replicates the job into a case on this page. */}
      {showAddBreakdown && (
        <CreateJobModal
          date={todaySg()}
          pics={[]}
          breakdownFlow
          onClose={() => setShowAddBreakdown(false)}
          onCreated={() => {
            setShowAddBreakdown(false);
            queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
            queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
            queryClient.invalidateQueries({ queryKey: ['detailing'] });
          }}
        />
      )}
    </Page>
  );
}

function recoveryDescription(loading: boolean, failed: boolean, count: number): string {
  if (failed) return 'Recovery data unavailable or out of date';
  if (loading) return 'Loading recovery cases…';
  return `${count} open ${count === 1 ? 'case' : 'cases'} · unclaimed first, then oldest · refreshes every 15s`;
}

function RecoveryFeedback({ loadFailed, hasData, retrying, onRetry }: {
  loadFailed: boolean; hasData: boolean; retrying: boolean; onRetry: () => void;
}) {
  if (!loadFailed) return null;
  return (
    <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 border-[var(--color-danger)]/30 p-4">
      <div>
        <p className="text-sm font-semibold text-[var(--color-danger)]">Could not refresh recovery cases</p>
        <p className="mt-1 text-xs text-neutral-600">{hasData ? 'Showing the last available data. Case status may have changed.' : 'Check your connection and try again. No case status has been confirmed.'}</p>
      </div>
      <Button variant="outline" loading={retrying} onClick={onRetry}>Retry</Button>
    </div>
  );
}
