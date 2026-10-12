'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import SaveBar from '@/components/ui/SaveBar';
import { useDebounced } from '@/hooks/useDebounced';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useEditableFields } from '@/hooks/useEditableFields';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import CreateVehicleModal, { type CreateFieldDef } from '@/components/fleet/CreateVehicleModal';
import {
  CLAIM_TYPES,
  isAccidentTabKey,
  REGISTER_TABS,
  type AccidentAction,
  type AccidentRegister,
  type AccidentTabKey,
} from '@/lib/accidentCases';
import { vehiclePlateError } from '@/lib/vehiclePlate';
import { legacyDateTimeText } from '@/components/ui/form/dateValues';
import AccidentFilters from '@/components/accidents/AccidentFilters';
import AccidentStatsStrip from '@/components/accidents/AccidentStatsStrip';
import AccidentTabBar from '@/components/accidents/AccidentTabBar';
import { sectionOptions, TAB_LABEL } from '@/components/accidents/accidentLabels';
import type { AccidentRow, AccidentSave, AccidentStats } from '@/components/accidents/types';
import AccidentRegisterBody from './_components/AccidentRegisterBody';
import { registerPhase } from './_components/registerPhase';

interface ApiResponse {
  success: boolean;
  data: AccidentRow[];
  stats: AccidentStats;
}

// "Log accident" modal fields — POST /api/accidents contract (Backlog only).
const CREATE_FIELDS: CreateFieldDef[] = [
  // Plate outside the fleet list is allowed only through the explicit "Use 'x'" row.
  { key: 'vehicleNo', label: 'Vehicle plate', required: true, type: 'lookup', lookup: 'plate', allowFreeText: true, placeholder: 'Search plate, e.g. SBA1234A', validate: vehiclePlateError },
  { key: 'mxAccidentNo', label: 'MX accident no' },
  { key: 'orderId', label: 'Pitstop order ID' },
  {
    key: 'claimType',
    label: 'Claim type',
    type: 'select',
    placeholder: 'Select claim type',
    options: CLAIM_TYPES.map((c) => ({ value: c.value, label: c.label })),
  },
  {
    key: 'section',
    label: 'Group',
    type: 'select',
    options: sectionOptions('BACKLOG'),
  },
  { key: 'cce', label: 'CCE', type: 'lookup', lookup: 'cce', placeholder: 'Search CCE' },
  // Picker value is stored in the column's existing text shape ("13/07/2026 0930HRS").
  { key: 'dateOfAccident', label: 'Date and time of accident', type: 'datetime', toPayload: legacyDateTimeText },
  { key: 'description', label: 'Accident description' },
  { key: 'workshop', label: 'Workshop', type: 'lookup', lookup: 'workshop', placeholder: 'Search workshop' },
  { key: 'customer', label: 'Customer', type: 'lookup', lookup: 'customer', placeholder: 'Search customer' },
  { key: 'vehicleModel', label: 'Vehicle model' },
  { key: 'dateInWs', label: 'Date in workshop', type: 'date' },
  { key: 'estReadyDate', label: 'Est. ready date', type: 'date' },
];

function countedOptions(record: Record<string, number> = {}): { label: string; value: string; count: number }[] {
  return Object.entries(record)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, count]) => ({ label: k, value: k, count }));
}

interface RegisterView {
  tab: AccidentTabKey;
  register: AccidentRegister;
  tabLabel: string;
}

/** Resolve the `?tab=` query value to a known register tab (falls back to Backlog). */
function resolveRegisterView(rawTab: string | null): RegisterView {
  const tab: AccidentTabKey = rawTab !== null && isAccidentTabKey(rawTab) ? rawTab : 'backlog';
  const meta = REGISTER_TABS.find((t) => t.key === tab);
  return { tab, register: meta?.db ?? 'BACKLOG', tabLabel: TAB_LABEL[tab] };
}

function headerDescription(statsLoading: boolean, total: number | undefined, tabLabel: string): string {
  return statsLoading ? 'Loading cases…' : `${(total ?? 0).toLocaleString('en-SG')} cases · ${tabLabel.toLowerCase()}`;
}

function hasAnyFilter(q: string, section: string, cce: string, claimType: string): boolean {
  return Boolean(q.trim() || section || cce || claimType);
}

function AccidentsInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { tab, register, tabLabel } = resolveRegisterView(searchParams.get('tab'));

  const [q, setQ] = useState('');
  const [section, setSection] = useState('');
  const [cce, setCce] = useState('');
  const [claimType, setClaimType] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const debouncedQ = useDebounced(q, 350);

  const handleTabChange = (next: AccidentTabKey) => {
    if (next === tab) return;
    setQ('');
    setSection('');
    setCce('');
    setClaimType('');
    router.replace(`/accidents?tab=${next}`);
  };

  const clearFilters = () => {
    setQ('');
    setSection('');
    setCce('');
    setClaimType('');
  };

  const { data, isLoading, isError, refetch } = useQuery<ApiResponse>({
    queryKey: ['accidents', tab, debouncedQ.trim(), section, cce, claimType],
    queryFn: async () => {
      const params = new URLSearchParams({ tab });
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (section) params.set('section', section);
      if (cce) params.set('cce', cce);
      if (claimType) params.set('claimType', claimType);
      const res = await fetch(`/api/accidents?${params}`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      let json: Partial<ApiResponse> & { error?: string } = {};
      try {
        json = await res.json();
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as ApiResponse;
    },
  });

  // Field-level edit grants — null while loading = don't grey (server enforces).
  const editableFields = useEditableFields('accidents');
  const { canCreate, canDo } = useModulePermissions('accidents');
  const canEdit = useCallback(
    (field: string) => editableFields === null || editableFields.has(field),
    [editableFields],
  );

  // Inline edits are staged and flushed via SaveBar.
  const { stage, isDirty, count, saving, error, save, discard } = useStagedEdits({
    queryKey: ['accidents'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/accidents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) {
        const errJson: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(errJson.error ?? `HTTP ${res.status}`);
      }
      const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
    },
    applyOptimistic: (old, id, field, value) => {
      const o = old as ApiResponse | undefined;
      if (!o?.data) return old;
      return { ...o, data: o.data.map((r) => (r.id === id ? { ...r, [field]: value } : r)) };
    },
  });
  useUnsavedGuard(isDirty);
  const handleSave: AccidentSave = useCallback(
    (id, field, value) => stage(id, field, value),
    [stage],
  );

  // Lifecycle actions apply immediately (they move the case between groups /
  // registers server-side) and then refresh both tabs.
  const handleAction = useCallback(
    async (id: string, action: AccidentAction) => {
      const res = await fetch('/api/accidents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) {
        const errJson: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(errJson.error ?? `HTTP ${res.status}`);
      }
      const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ['accidents'] });
    },
    [queryClient],
  );

  const rows = useMemo(() => data?.data ?? [], [data]);
  const stats = data?.stats;
  const statsLoading = isLoading && !data;
  const hasActiveFilters = hasAnyFilter(q, section, cce, claimType);
  const activeCount = statsLoading ? null : stats?.total;

  // The API groups by CCE code (SHIRLEENCHIUXY); the filter shows the person's name.
  const { name: personName } = usePeopleDirectory();
  const cceOptions = useMemo(
    () => countedOptions(stats?.byCce)
      .map((o) => ({ ...o, label: personName(o.value) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [stats, personName],
  );
  const claimTypeOptions = useMemo(() => countedOptions(stats?.byClaimType), [stats]);

  return (
    <Page>
      <PageHeader
        title="Accident"
        description={headerDescription(statsLoading, stats?.total, tabLabel)}
        actions={
          canCreate ? (
            <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
              Log accident
            </Button>
          ) : null
        }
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
        section={section}
        onSectionChip={(v) => setSection((prev) => (prev === v ? '' : v))}
        onClearFilters={clearFilters}
      />

      <AccidentTabBar activeTab={tab} onTabChange={handleTabChange} activeCount={activeCount} />

      <AccidentFilters
        register={register}
        q={q}
        onQChange={setQ}
        section={section}
        onSectionChange={setSection}
        cce={cce}
        onCceChange={setCce}
        claimType={claimType}
        onClaimTypeChange={setClaimType}
        cceOptions={cceOptions}
        claimTypeOptions={claimTypeOptions}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      />

      <AccidentRegisterBody
        phase={registerPhase(isError, statsLoading)}
        rows={rows}
        hasActiveFilters={hasActiveFilters}
        onRetry={() => refetch()}
        onClearFilters={clearFilters}
        register={register}
        resetKey={[tab, debouncedQ.trim(), section, cce, claimType].join('|')}
        onSave={handleSave}
        onAction={handleAction}
        canEdit={canEdit}
        canDo={canDo}
      />

      <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />
    </Page>
  );
}

export default function AccidentsPage() {
  return (
    <Suspense fallback={null}>
      <AccidentsInner />
    </Suspense>
  );
}
