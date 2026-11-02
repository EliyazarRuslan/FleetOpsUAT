'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import FAB from '@/components/ui/fab';
import ExportButton from '@/components/ui/ExportButton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import LtaTable from './_components/LtaTable';
import LogTestDriveModal from './_components/LogTestDriveModal';
import LtaDocumentsModal from './_components/LtaDocumentsModal';
import {
  STATUS_OPTIONS,
  type LtaInspection,
  type LtaListResponse,
  type LtaPatchResponse,
  type LtaStatus,
} from './_components/types';

type StatusFilter = LtaStatus | '';

const DUE_WINDOW_DAYS = 14;

export default function LtaInspectionsPage() {
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [dueSoonOnly, setDueSoonOnly] = useState(false);
  const [showTestDrive, setShowTestDrive] = useState(false);
  const [docsRow, setDocsRow] = useState<LtaInspection | null>(null);

  const queryKey = ['lta-inspections', { statusFilter, dueSoonOnly }] as const;

  const { data, isPending, isError, error, refetch, isFetching } = useQuery<LtaListResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (dueSoonOnly) params.set('dueWithinDays', String(DUE_WINDOW_DAYS));

      const qs = params.toString();
      const res = await fetch(`/api/lta-inspections${qs ? `?${qs}` : ''}`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error((err as { error?: string } | null)?.error || `HTTP ${res.status}`);
      }
      let json: LtaListResponse;
      try {
        json = (await res.json()) as LtaListResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const rows = useMemo(() => data?.data ?? [], [data]);

  const stats = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let booked = 0;
    let pending = 0;
    for (const r of rows) {
      if (r.status === 'BOOKED') booked += 1;
      if (r.status === 'PENDING') pending += 1;
      if (r.daysLeft != null) {
        if (r.daysLeft < 0) overdue += 1;
        else if (r.daysLeft < DUE_WINDOW_DAYS) dueSoon += 1;
      }
    }
    return { overdue, dueSoon, booked, pending };
  }, [rows]);

  /* --------------------------- PATCH mutation --------------------------- */

  type PatchVars = {
    row: LtaInspection;
    body: { status?: LtaStatus; remarks?: string };
    successMsg: string;
  };

  const patch = useMutation({
    mutationFn: async ({ row, body }: PatchVars) => {
      const res = await fetch(`/api/lta-inspections?id=${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error((err as { error?: string } | null)?.error || 'Update failed');
      }
      let json: LtaPatchResponse;
      try {
        json = (await res.json()) as LtaPatchResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!json.success) throw new Error(json.error || 'Update failed');
      return json;
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.successMsg);
      queryClient.invalidateQueries({ queryKey: ['lta-inspections'] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    },
  });

  const onStatusChange = (row: LtaInspection, status: LtaStatus) => {
    if (status === row.status) return;
    patch.mutate({ row, body: { status }, successMsg: `${row.vehicleNumber} → ${status}` });
  };

  const onRemarksSave = (row: LtaInspection, remarks: string) => {
    patch.mutate({ row, body: { remarks }, successMsg: `${row.vehicleNumber} remarks updated` });
  };

  const hasFilters = statusFilter !== '' || dueSoonOnly;

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Compliance"
        title="LTA Inspections"
        description="Vehicles due for LTA periodic inspection and road-tax renewal"
        actions={
          <>
            <Button onClick={() => setShowTestDrive(true)} variant="command" className="hidden md:inline-flex">
              Log Test Drive
            </Button>
            <ExportButton items={[{ type: 'lta-inspections', label: 'LTA Inspections' }]} />
          </>
        }
      />

      <div className="signature-stats grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          title="Overdue"
          value={stats.overdue}
          icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          color="red"
        />
        <StatCard
          title={`Due ≤${DUE_WINDOW_DAYS}d`}
          value={stats.dueSoon}
          icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          color="orange"
        />
        <StatCard
          title="Booked"
          value={stats.booked}
          icon="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          color="blue"
        />
        <StatCard
          title="Pending"
          value={stats.pending}
          icon="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
          color="yellow"
        />
      </div>

      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        <Chip label="All" active={statusFilter === '' && !dueSoonOnly} onClick={() => { setStatusFilter(''); setDueSoonOnly(false); }} />
        {STATUS_OPTIONS.map((o) => (
          <Chip
            key={o.value}
            label={o.label}
            active={statusFilter === o.value}
            onClick={() => setStatusFilter((prev) => (prev === o.value ? '' : o.value))}
          />
        ))}
        <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
        <Chip
          label={`Due ≤${DUE_WINDOW_DAYS} days`}
          active={dueSoonOnly}
          onClick={() => setDueSoonOnly((v) => !v)}
        />
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => { setStatusFilter(''); setDueSoonOnly(false); }}>
            Clear filters
          </Button>
        )}
      </div>

      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load LTA inspections'}
          action={<Button variant="ghost" size="compact" onClick={() => refetch()}>Retry</Button>}
        />
      )}

      {isPending ? (
        <SkeletonTable rows={8} cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No inspections"
          description={hasFilters ? 'No vehicles match the current filters.' : 'No vehicles currently require LTA inspection.'}
        />
      ) : (
        <LtaTable
          rows={rows}
          busy={patch.isPending || isFetching}
          onStatusChange={onStatusChange}
          onRemarksSave={onRemarksSave}
          onOpenDocs={setDocsRow}
        />
      )}

      {docsRow && (
        <LtaDocumentsModal inspection={docsRow} onClose={() => setDocsRow(null)} />
      )}

      <FAB label="Log Test Drive" onClick={() => setShowTestDrive(true)} />

      <LogTestDriveModal
        open={showTestDrive}
        onClose={() => setShowTestDrive(false)}
        onLogged={() => queryClient.invalidateQueries({ queryKey: ['lta-inspections'] })}
      />
    </div>
  );
}

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
        active
          ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-accessible)]'
          : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]',
      )}
    >
      {label}
    </button>
  );
}
