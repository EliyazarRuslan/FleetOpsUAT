'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { toast } from '@/components/ui/Toast';
import AssignSalesModal from './_components/AssignSalesModal';
import CheckOutModal from './_components/CheckOutModal';
import ExchangeButton from './_components/ExchangeButton';
import ExportButton from '@/components/ui/ExportButton';
import JobList, {
  type OpenRentalJob,
  type OpenRentalTab,
} from './_components/JobCard';
import { TAB_LABELS } from './_components/labels';

interface JobsResponse {
  success: boolean;
  data?: OpenRentalJob[];
  error?: string;
}

interface MeResponse {
  success: boolean;
  data?: {
    id: number;
    email: string;
    full_name: string;
    role: string;
    roles?: string[];
    branch_id: number | null;
  };
}

const ELEVATED_ROLES = new Set(['super_admin', 'branch_manager']);

export default function OpenRentalsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { canDo, canEdit } = useModulePermissions('open-rentals');
  const [activeTab, setActiveTab] = useState<OpenRentalTab>('unassigned');
  const [assignTarget, setAssignTarget] = useState<{ jobId: string; title: string } | null>(null);
  const [checkOutTarget, setCheckOutTarget] = useState<{ vehicleNumber: string; title: string } | null>(null);

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      const json = (await res.json()) as MeResponse;
      if (!json.success) throw new Error('Not authenticated');
      return json;
    },
    staleTime: 5 * 60_000,
  });

  const me = meData?.data ?? null;
  // Memoized so the conditional fallbacks don't mint a new array every render
  // and invalidate the visibleAwaiting useMemo below.
  const meRoles: string[] = useMemo(
    () => (me ? (me.roles && me.roles.length > 0 ? me.roles : [me.role]) : []),
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when `me` ref changes
    [me],
  );
  const isElevated = meRoles.some((r) => ELEVATED_ROLES.has(r));
  const isCce = meRoles.includes('cce') || meRoles.includes('customer_service') || isElevated;

  const { data: jobsData, isError: jobsIsError, error: jobsError, isPending: jobsIsPending, refetch: jobsRefetch } = useQuery<JobsResponse>({
    queryKey: ['open-rentals'],
    queryFn: async () => {
      // /api/jobs accepts a single status param — fire both buckets in
      // parallel so we never lose visibility on the accepted (IN_PROGRESS) lane.
      const [pendingRes, activeRes] = await Promise.all([
        fetch('/api/jobs?jobType=OPEN_RENTAL_HANDOFF&status=PENDING&limit=100'),
        fetch('/api/jobs?jobType=OPEN_RENTAL_HANDOFF&status=IN_PROGRESS&limit=100'),
      ]);
      const pendingJson = (await pendingRes.json()) as JobsResponse;
      const activeJson = (await activeRes.json()) as JobsResponse;
      if (!pendingRes.ok || !pendingJson.success) throw new Error(pendingJson.error || 'Failed to load');
      if (!activeRes.ok || !activeJson.success) throw new Error(activeJson.error || 'Failed to load');
      const merged = [...(pendingJson.data ?? []), ...(activeJson.data ?? [])];
      return { success: true, data: merged };
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });

  // Memoized so the `?? []` fallback doesn't mint a new array every render
  // and invalidate the buckets useMemo below.
  const allJobs = useMemo(() => jobsData?.data ?? [], [jobsData]);

  const buckets = useMemo(() => {
    const unassigned: OpenRentalJob[] = [];
    const awaiting: OpenRentalJob[] = [];
    const accepted: OpenRentalJob[] = [];

    for (const j of allJobs) {
      if (j.openRentalAcceptedAt != null) {
        accepted.push(j);
      } else if (j.assignedSalesExecId == null) {
        unassigned.push(j);
      } else {
        awaiting.push(j);
      }
    }
    return { unassigned, awaiting, accepted };
  }, [allJobs]);

  // Customer Service users only see their own awaiting jobs (elevated viewers see everyone's).
  const visibleAwaiting = useMemo(() => {
    if (!me || isElevated) return buckets.awaiting;
    if (meRoles.includes('customer_service') && !isElevated) {
      return buckets.awaiting.filter((j) => j.assignedSalesExecId === me.id);
    }
    if (meRoles.includes('sales_exec') && !isElevated) {
      return buckets.awaiting.filter((j) => j.assignedSalesExecId === me.id);
    }
    return buckets.awaiting;
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when buckets/me/roles change
  }, [buckets.awaiting, me, meRoles, isElevated]);

  const acceptMutation = useMutation({
    mutationFn: async (jobId: string) => {
      const res = await fetch(`/api/jobs/${jobId}/open-rental/accept`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to accept');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to accept');
      return json;
    },
    onSuccess: () => {
      toast.success('Open rental accepted');
      queryClient.invalidateQueries({ queryKey: ['open-rentals'] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to accept');
    },
  });

  const totals: Record<OpenRentalTab, number> = {
    unassigned: buckets.unassigned.length,
    awaiting: visibleAwaiting.length,
    accepted: buckets.accepted.length,
  };

  const visibleJobs = activeTab === 'unassigned'
    ? buckets.unassigned
    : activeTab === 'awaiting'
      ? visibleAwaiting
      : buckets.accepted;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Sales"
        title="Open Rentals"
        description="Vehicles assigned for open rental customer pickup"
        actions={<>
          {<ExportButton
              items={[{ type: 'open-rentals', label: 'Open Rentals' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />}
          <ExchangeButton disabled={!canDo('exchange')} />
        </>}
      />

      <div className="signature-stats grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SummaryTile label="Unassigned" value={totals.unassigned} tone="warning" />
        <SummaryTile label="Awaiting Acceptance" value={totals.awaiting} tone="info" />
        <SummaryTile label="Accepted" value={totals.accepted} tone="success" />
      </div>

      <div className="flex flex-wrap gap-1 border-b border-neutral-200">
        {(['unassigned', 'awaiting', 'accepted'] as OpenRentalTab[]).map((tab) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={
                'px-4 py-2 text-sm font-medium border-b-2 transition-colors ' +
                (active
                  ? 'border-ink text-ink'
                  : 'border-transparent text-neutral-500 hover:text-ink')
              }
            >
              {TAB_LABELS[tab]}
              <span
                className={
                  'ml-2 inline-flex items-center justify-center min-w-[1.5rem] rounded-full px-1.5 text-xs ' +
                  (active ? 'bg-inverse text-on-inverse' : 'bg-neutral-100 text-neutral-600')
                }
              >
                {totals[tab]}
              </span>
            </button>
          );
        })}
      </div>

      {jobsIsError && (
        <ErrorInlineAlert
          message={jobsError instanceof Error ? jobsError.message : 'Failed to load open rentals'}
          action={<Button variant="ghost" size="compact" onClick={() => jobsRefetch()}>Retry</Button>}
        />
      )}

      {jobsIsPending ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
            <div key={i} className="card p-5 space-y-3">
              <div className="h-4 w-40 animate-pulse rounded bg-neutral-100" />
              <div className="h-3 w-64 animate-pulse rounded bg-neutral-100" />
              <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
              <div className="h-8 w-28 animate-pulse rounded bg-neutral-100" />
            </div>
          ))}
        </div>
      ) : (
        <JobList
          tab={activeTab}
          jobs={visibleJobs}
          me={me}
          isCce={isCce}
          isElevated={isElevated}
          onAssign={(job) => setAssignTarget({ jobId: job.id, title: job.title })}
          onAccept={(job) => acceptMutation.mutate(job.id)}
          onCheckOut={(job) => {
            const vn = job.sourceVehicle?.vehicleNumber;
            if (vn) setCheckOutTarget({ vehicleNumber: vn, title: job.title });
          }}
          onCloseRental={(job) => {
            const vn = job.sourceVehicle?.vehicleNumber;
            if (!vn) return;
            const params = new URLSearchParams({
              vehicle: vn,
              jobId: job.id,
              checkIn: '1',
            });
            router.push(`/close-rentals?${params.toString()}`);
          }}
          accepting={acceptMutation.isPending}
          canDo={canDo}
        />
      )}

      <AssignSalesModal
        open={assignTarget !== null}
        jobId={assignTarget?.jobId ?? null}
        jobTitle={assignTarget?.title ?? ''}
        onClose={() => setAssignTarget(null)}
        canSubmit={canDo('assign-sales')}
      />

      <CheckOutModal
        open={checkOutTarget !== null}
        vehicleNumber={checkOutTarget?.vehicleNumber ?? null}
        jobTitle={checkOutTarget?.title}
        onClose={() => setCheckOutTarget(null)}
        invalidateKeys={[['open-rentals']]}
        canEdit={canEdit}
        canConfirm={canDo('check-out')}
      />
    </div>
  );
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone: 'success' | 'info' | 'warning' }) {
  const colorClass = tone === 'success'
    ? 'text-[var(--status-success-fg)]'
    : tone === 'warning'
      ? 'text-[var(--status-warning-fg)]'
      : 'text-[var(--status-info-fg)]';
  return (
    <div className="card signature-stat p-4 text-center" data-tone={tone}>
      <p className={`signature-value text-2xl font-semibold ${value > 0 ? colorClass : 'text-neutral-400'}`}>{value}</p>
      <p className="signature-label text-xs font-semibold uppercase text-neutral-400">{label}</p>
    </div>
  );
}
