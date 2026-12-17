'use client';

import { fmtNumber } from '@/lib/format/number';
import { Suspense, useCallback, useMemo, useState } from 'react';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { useRouter, useSearchParams } from 'next/navigation';
import Button from '@/components/ui/Button';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import SaveBar from '@/components/ui/SaveBar';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { usePageParam } from '@/hooks/useUrlState';
import CreateVehicleModal from '@/components/fleet/CreateVehicleModal';
import { claimTypeLabel, isAccidentTabKey, REGISTER_TABS, type AccidentRegister, type AccidentTabKey } from '@/lib/accidentCases';
import AccidentFilters from '@/components/accidents/AccidentFilters';
import AccidentStatsStrip from '@/components/accidents/AccidentStatsStrip';
import AccidentTabBar, { type AccidentViewKey } from '@/components/accidents/AccidentTabBar';
import { accidentCreateFields } from '@/components/accidents/accidentFields';
import { filterByKpi } from '@/components/accidents/accidentKpi';
import { TAB_LABEL } from '@/components/accidents/accidentLabels';
import type { AccidentSave } from '@/components/accidents/types';
import AccidentRegisterBody from './_components/AccidentRegisterBody';
import { registerPhase } from './_components/registerPhase';
import { useAccidentFilters } from './_lib/useAccidentFilters';
import { useAccidentList, useAccidentWrites, useTabTotal, type AccidentsResponse } from './_lib/useAccidentData';
import IncidentsPage from './_components/IncidentsPage';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';

// "Log accident" fields — the same list (labels, order) as the case drawer;
// keys are the POST /api/accidents contract (Backlog only).
const CREATE_FIELDS = accidentCreateFields();

type CountedOption = { label: string; value: string; count: number };

function countedOptions(record: Record<string, number> = {}, label: (key: string) => string = (k) => k): CountedOption[] {
  return Object.entries(record)
    .map(([k, count]) => ({ label: label(k), value: k, count }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

interface RegisterView {
  tab: AccidentTabKey;
  otherTab: AccidentTabKey;
  register: AccidentRegister;
  tabLabel: string;
}

/** Resolve the `?tab=` query value to a known register tab (falls back to Backlog). */
function resolveRegisterView(rawTab: string | null): RegisterView {
  const tab: AccidentTabKey = rawTab !== null && isAccidentTabKey(rawTab) ? rawTab : 'backlog';
  const meta = REGISTER_TABS.find((t) => t.key === tab);
  const otherTab = REGISTER_TABS.find((t) => t.key !== tab)?.key ?? 'repair-done';
  return { tab, otherTab, register: meta?.db ?? 'BACKLOG', tabLabel: TAB_LABEL[tab] };
}

function headerDescription(statsLoading: boolean, total: number | undefined, tabLabel: string): string {
  return statsLoading ? 'Loading cases…' : `${fmtNumber(total ?? 0)} cases · ${tabLabel.toLowerCase()}`;
}

/** Inline table edits are staged and flushed via SaveBar. */
function useAccidentStaging(patchRow: (body: Record<string, string>) => Promise<void>) {
  const staged = useStagedEdits({
    queryKey: ['accidents'],
    patchRow: (id, fields) => patchRow({ ...(fields as Record<string, string>), id }),
    applyOptimistic: (old, id, field, value) => {
      const o = old as AccidentsResponse | undefined;
      if (!o?.data) return old;
      return { ...o, data: o.data.map((r) => (r.id === id ? { ...r, [field]: value } : r)) };
    },
  });
  useUnsavedGuard(staged.isDirty);
  const { stage } = staged;
  const onSave: AccidentSave = useCallback((id, field, value) => stage(id, field, value), [stage]);
  return { ...staged, onSave };
}

function useFilterOptions(data: AccidentsResponse | undefined) {
  // The API groups by CCE code (SHIRLEENCHIUXY); the filter shows the person's name.
  const { name: personName } = usePeopleDirectory();
  const stats = data?.stats;
  const cceOptions = useMemo(() => countedOptions(stats?.byCce, personName), [stats, personName]);
  const claimTypeOptions = useMemo(() => countedOptions(stats?.byClaimType, claimTypeLabel), [stats]);
  return { cceOptions, claimTypeOptions };
}

function AccidentsInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { tab, otherTab, register, tabLabel } = resolveRegisterView(searchParams.get('tab'));
  const [page, setPage] = usePageParam();
  const filters = useAccidentFilters(() => { if (page !== 1) setPage(1); });
  const [createOpen, setCreateOpen] = useState(false);

  const handleTabChange = (next: AccidentViewKey) => {
    if (next === tab) return;
    filters.reset();
    // Replacing the query also drops ?page=.
    router.replace(`/accidents?tab=${next}`);
  };

  const { data, isLoading, isError, refetch } = useAccidentList(tab, filters);
  const otherTotal = useTabTotal(otherTab);
  const writes = useAccidentWrites();
  const staging = useAccidentStaging(writes.patchRow);
  const options = useFilterOptions(data);

  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('accidents');
  const { canCreate, canDo } = useModulePermissions('accidents');
  const canEdit = useCallback((field: string) => editableFields === null || editableFields.has(field), [editableFields]);

  const rows = useMemo(() => filterByKpi(data?.data ?? [], filters.kpi), [data, filters.kpi]);
  const stats = data?.stats;
  const statsLoading = isLoading && !data;
  const counts = { [tab]: statsLoading ? null : stats?.total ?? null, [otherTab]: otherTotal };
  const openLog = canCreate ? () => setCreateOpen(true) : undefined;

  return (
    <Page>
      <PageHeader
        title="Accident"
        description={headerDescription(statsLoading, stats?.total, tabLabel)}
        actions={openLog ? <Button variant="primary" size="md" onClick={openLog}>+ Log accident</Button> : null}
      />

      <CreateVehicleModal
        title="Log accident"
        endpoint="/api/accidents"
        fields={CREATE_FIELDS}
        size="lg"
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { void refetch(); }}
      />

      <AccidentStatsStrip
        stats={stats}
        loading={statsLoading}
        register={register}
        section={filters.section}
        kpi={filters.kpi}
        onSectionChip={filters.toggleSection}
        onKpiChip={filters.toggleKpi}
        onClearFilters={filters.clear}
      />

      <AccidentTabBar activeTab={tab} onTabChange={handleTabChange} counts={counts} withIncidents={accidentSasEnabledInBrowserBundle()} />

      <AccidentFilters
        register={register}
        q={filters.input}
        onQChange={filters.onSearch}
        onQClear={filters.clearSearch}
        section={filters.section}
        onSectionChange={filters.setSection}
        cce={filters.cce}
        onCceChange={filters.setCce}
        claimType={filters.claimType}
        onClaimTypeChange={filters.setClaimType}
        cceOptions={options.cceOptions}
        claimTypeOptions={options.claimTypeOptions}
        hasActiveFilters={filters.hasActive}
        onClear={filters.clear}
      />

      <AccidentRegisterBody
        phase={registerPhase(isError, statsLoading)}
        rows={rows}
        hasActiveFilters={filters.hasActive}
        onRetry={() => refetch()}
        onClearFilters={filters.clear}
        register={register}
        page={page}
        onPage={setPage}
        onSave={staging.onSave}
        onPatch={writes.patchCase}
        onAction={writes.runAction}
        canEdit={canEdit}
        canDo={canDo}
        onLog={openLog}
      />

      <SaveBar count={staging.count} saving={staging.saving} error={staging.error} onSave={staging.save} onDiscard={staging.discard} />
    </Page>
  );
}

/** `?tab=incidents` (flag on) is the incident-case view; anything else is a register, exactly as before. */
function AccidentsView() {
  const searchParams = useSearchParams();
  if (accidentSasEnabledInBrowserBundle() && searchParams.get('tab') === 'incidents') return <IncidentsPage />;
  return <AccidentsInner />;
}

export default function AccidentsPage() {
  return (
    <Suspense fallback={null}>
      <AccidentsView />
    </Suspense>
  );
}
