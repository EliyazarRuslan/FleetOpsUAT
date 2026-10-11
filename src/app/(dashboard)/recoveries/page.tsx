'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import CreateJobModal from '@/app/(dashboard)/command-center/_components/CreateJobModal';
import { todaySg } from '@/lib/sgTime';
import { compareRecoveryCases } from '@/lib/breakdownTone';
import CaseFilters from './_components/CaseFilters';
import OpenCases from './_components/OpenCases';
import ResolvedCases from './_components/ResolvedCases';
import { caseColumnLayout, filterOpenCases, matchesSearch } from './_lib/caseView';
import type { BreakdownCase } from './_lib/types';

export default function RecoveriesPage() {
  // Recovery/Breakdown quick-create — same CreateJobModal flow as the planner
  // (Breakdown slot locked, CCR/SRT Job PIC), moved here so Recoveries owns it.
  const [showAddBreakdown, setShowAddBreakdown] = useState(false);
  // Client-side filters over the loaded cases (the page keeps no URL state).
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState('');
  const queryClient = useQueryClient();

  const { data, isLoading, isError, isFetching, refetch } = useQuery<{ success: boolean; data: BreakdownCase[] }>({
    queryKey: ['breakdowns'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?includeResolved=true');
      if (!res.ok) throw new Error(`Failed to load breakdowns (HTTP ${res.status})`);
      const result = await res.json();
      if (!result.success || !Array.isArray(result.data)) throw new Error('Invalid recovery response');
      return result;
    },
    refetchInterval: 15_000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/breakdowns/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    },
  });

  const cases = data?.data ?? [];
  const openCases = cases.filter((c) => c.status === 'OPEN').sort(compareRecoveryCases);
  const resolvedCases = cases.filter((c) => c.status === 'RESOLVED');
  const shownOpen = filterOpenCases(openCases, query, stage);
  const shownResolved = resolvedCases.filter((c) => matchesSearch(c, query));
  const layout = caseColumnLayout(shownOpen);

  const closeCase = (c: BreakdownCase) => {
    if (!window.confirm(`Close the case for ${c.vehicle.vehicleNumber}? It moves to Resolved.`)) return;
    updateMutation.mutate({ id: c.id, payload: { status: 'RESOLVED' } });
  };
  const clearFilters = () => { setQuery(''); setStage(''); };

  return (
    <Page>
      <PageHeader
        title="Recovery & Breakdown"
        description={recoveryDescription(isLoading, isError, openCases.length)}
        actions={
          <Button
            variant="primary"
            onClick={() => setShowAddBreakdown(true)}
            title="Adds a recovery/breakdown job to the planner's Breakdown slot and opens a case here"
          >
            New recovery
          </Button>
        }
      />

      <RecoveryFeedback loadFailed={isError} hasData={Boolean(data)} retrying={isFetching} onRetry={() => void refetch()} closeError={updateMutation.error} />

      {cases.length > 0 && (
        <CaseFilters query={query} stage={stage} onQuery={setQuery} onStage={setStage} uniformNote={layout.uniformNote} />
      )}

      <OpenCases
        loading={isLoading}
        loadFailed={isError}
        totalOpen={openCases.length}
        resolvedCount={resolvedCases.length}
        cases={shownOpen}
        layout={layout}
        closingCaseId={updateMutation.isPending ? updateMutation.variables?.id ?? null : null}
        onCloseCase={closeCase}
        onNew={() => setShowAddBreakdown(true)}
        onClearFilters={clearFilters}
      />

      <ResolvedCases cases={shownResolved} />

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

function RecoveryFeedback({ loadFailed, hasData, retrying, onRetry, closeError }: {
  loadFailed: boolean; hasData: boolean; retrying: boolean; onRetry: () => void; closeError: Error | null;
}) {
  return <>
    {loadFailed && (
      <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 border-[var(--color-danger)]/30 p-4">
        <div>
          <p className="text-sm font-semibold text-[var(--color-danger)]">Could not refresh recovery cases</p>
          <p className="mt-1 text-xs text-neutral-600">{hasData ? 'Showing the last available data. Case status may have changed.' : 'Check your connection and try again. No case status has been confirmed.'}</p>
        </div>
        <Button variant="outline" loading={retrying} onClick={onRetry}>Retry</Button>
      </div>
    )}
    {closeError && (
      <div role="alert" className="card p-4 text-sm text-[var(--color-danger)]">
        Could not close the case. {closeError.message || 'Please try again.'} Your case remains in the list until closing is confirmed.
      </div>
    )}
  </>;
}
