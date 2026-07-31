'use client';

import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import StatCard from '@/components/ui/StatCard';
import { useModulePermissions } from '@/hooks/useModulePermissions';

interface BreakdownClaimRow {
  id: number;
  breakdownCaseId: number | null;
  jobRef: string | null;
  submittedAt: string;
  approvalStatus: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
  severity: string | null;
  incidentType: string | null; // ACCIDENT | BREAKDOWN
  location: string | null;
  // Mobile-origin rows have token=null and runnerName is filled from the
  // mobile_users.full_name join server-side; source discriminates LINK vs MOBILE.
  token: string | null;
  source?: string;
  runnerName: string | null;
  callerName: string | null;
  needsReplacement: boolean | null;
}

interface BreakdownClaimDetail {
  id: number;
  breakdownCaseId: number | null;
  jobRef: string | null;
  submittedAt: string;
  approvalStatus: string;
  rejectionReason: string | null;
  // Incident
  activationDate: string | null;
  activationTime: string | null;
  callTakenBy: string | null;
  incidentType: string | null; // ACCIDENT | BREAKDOWN
  location: string | null;
  breakdownDetails: string | null;
  remarks: string | null;
  // Vehicle (snapshot on the submission — may also be on the case)
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  // Caller
  callerName: string | null;
  callerHp: string | null;
  // Customer services
  needsReplacement: boolean | null;
  // Workshop (optional)
  workshop: string | null;
  accidentTo: string | null;
  towingVendor: string | null;
  towPhone: string | null;
  // Runner / linking info
  runnerName: string | null;
  runnerPhone: string | null;
  // Case context (if backend joins)
  breakdownCase?: {
    id: number;
    severity: string | null;
    urgency: string | null;
    towRequired: boolean | null;
    customerName: string | null;
    summary: string | null;
    reportedAt: string | null;
    resolvedAt: string | null;
  } | null;
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive list+detail+modal flow; sub-components share fetched claim row data
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/filter/modal concerns; independent state slices, no shared transitions
export default function BreakdownClaimsTab() {
  const { canDo } = useModulePermissions('incentives');
  // TODO: refactor to useReducer (8 useState — mixed list/selection/reject-flow concerns)
  const [rows, setRows] = useState<BreakdownClaimRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string>('PENDING');
  const [selected, setSelected] = useState<BreakdownClaimDetail | null>(null);
  const [actionError, setActionError] = useState('');
  const [confirmReject, setConfirmReject] = useState<BreakdownClaimDetail | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const res = await fetch(`/api/runner/breakdown-submissions?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.success) setRows(json.data ?? []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    void load();
  }, [load]);

  async function openDetail(id: number): Promise<void> {
    setActionError('');
    try {
      const res = await fetch(`/api/runner/breakdown-submissions/${id}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setActionError((j as { error?: string }).error || 'Failed to load submission');
        return;
      }
      const json = await res.json();
      if (json.success) setSelected(json.data);
      else setActionError(json.error || 'Failed to load submission');
    } catch {
      setActionError('Failed to load submission');
    }
  }

  async function approve(id: number): Promise<void> {
    setWorking(true);
    setActionError('');
    try {
      const res = await fetch(
        `/api/runner/breakdown-submissions/${id}/approve`,
        { method: 'POST' },
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Approve failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Approve failed');
      setSelected(null);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Approve failed');
    } finally {
      setWorking(false);
    }
  }

  async function reject(): Promise<void> {
    if (!confirmReject) return;
    setWorking(true);
    setActionError('');
    try {
      const res = await fetch(
        `/api/runner/breakdown-submissions/${confirmReject.id}/reject`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: rejectReason.trim() }),
        },
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Reject failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Reject failed');
      setConfirmReject(null);
      setRejectReason('');
      setSelected(null);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Reject failed');
    } finally {
      setWorking(false);
    }
  }

  const stats = {
    pending: rows.filter((r) => r.approvalStatus === 'PENDING').length,
    approved: rows.filter((r) => r.approvalStatus === 'APPROVED').length,
    rejected: rows.filter((r) => r.approvalStatus === 'REJECTED').length,
  };

  const columns: ResponsiveColumn<BreakdownClaimRow>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (r) => (
        <div>
          <div className="font-mono text-sm font-bold text-neutral-800">
            {r.vehicleNumber ?? '—'}
          </div>
          <div className="text-xs text-neutral-500">{r.company ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'jobRef',
      header: 'Job Ref',
      cell: (r) => (
        <span className="font-mono text-xs text-neutral-600">
          {r.jobRef ?? '—'}
        </span>
      ),
      hideOnMd: true,
    },
    {
      key: 'incidentType',
      header: 'Type',
      cell: (r) => (
        <span className="text-xs text-neutral-600">
          {r.incidentType ?? '—'}
        </span>
      ),
      hideOnMd: true,
    },
    {
      key: 'severity',
      header: 'Severity',
      cell: (r) => (r.severity ? <StatusBadge status={r.severity} /> : <span>-</span>),
    },
    {
      key: 'runner',
      header: 'SRT',
      cell: (r) => (
        <div className="text-sm">
          <div>{r.runnerName ?? '—'}</div>
          <div className="text-xs text-neutral-500">{r.callerName ?? '—'}</div>
        </div>
      ),
      hideOnMd: true,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge status={r.approvalStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (r) => (
        <Button
          variant="ghost"
          size="compact"
          onClick={() => void openDetail(r.id)}
          aria-label={`Review breakdown submission #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      ),
    },
  ];

  const mobileCard = (r: BreakdownClaimRow) => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm font-bold text-neutral-900">
            {r.vehicleNumber ?? '—'}
          </p>
          <p className="mt-0.5 text-xs text-neutral-500">
            {r.company ?? '—'} · {r.incidentType ?? '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-400">
            SRT: {r.runnerName ?? '—'}
            {r.location ? ` · ${r.location}` : ''}
          </p>
        </div>
        <StatusBadge status={r.approvalStatus} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        {r.severity ? <StatusBadge status={r.severity} /> : <span />}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void openDetail(r.id)}
          aria-label={`Review breakdown submission #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <StatCard
          title="Pending"
          value={stats.pending}
          icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          color="yellow"
        />
        <StatCard
          title="Approved"
          value={stats.approved}
          icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          color="green"
        />
        <StatCard
          title="Rejected"
          value={stats.rejected}
          icon="M6 18L18 6M6 6l12 12"
          color="red"
        />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
          <span>{actionError}</span>
          <Button
            variant="ghost"
            size="compact"
            onClick={() => setActionError('')}
            className="shrink-0 text-red-400 hover:text-red-600"
            aria-label="Dismiss error"
          >
            <svg
              className="size-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </Button>
        </div>
      )}

      <Select
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        options={[
          { label: 'All', value: '' },
          { label: 'Pending', value: 'PENDING' },
          { label: 'Approved', value: 'APPROVED' },
          { label: 'Rejected', value: 'REJECTED' },
        ]}
        className="w-48"
      />

      <ResponsiveTable<BreakdownClaimRow>
        data={rows}
        columns={columns}
        rowKey={(r) => String(r.id)}
        mobileCard={mobileCard}
        loading={loading}
        emptyTitle="No breakdown claims"
        variant="list"
      />

      <Dialog
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        variant="modal"
        size="lg"
        header={
          selected ? (
            <h2 className="truncate text-base font-semibold text-neutral-900">
              Breakdown #{selected.id}
              {selected.jobRef ? ` · ${selected.jobRef}` : ''}
              {' · '}
              {selected.vehicleNumber ?? '—'}
            </h2>
          ) : undefined
        }
      >
        {selected && (
          <div className="px-6 py-5">
            <BreakdownClaimDetailView
              claim={selected}
              working={working}
              canDo={canDo}
              onApprove={() => void approve(selected.id)}
              onReject={() => {
                setRejectReason('');
                setConfirmReject(selected);
              }}
            />
          </div>
        )}
      </Dialog>

      <Dialog
        isOpen={!!confirmReject}
        onClose={() => setConfirmReject(null)}
        variant="modal"
        size="sm"
        header={
          <h2 className="text-base font-semibold text-neutral-900">
            Reject breakdown submission
          </h2>
        }
      >
        <div className="space-y-4 px-6 py-5">
          <p className="text-sm text-neutral-600">Reason is shown to runner.</p>
          <textarea
            aria-label="Rejection reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="e.g. Location missing — please refile with correct details."
            className="w-full resize-y rounded-md border border-neutral-200 bg-white p-3 text-sm"
          />
          <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
            <Button
              variant="outline"
              onClick={() => setConfirmReject(null)}
              disabled={working}
              aria-label={`Cancel rejection of breakdown submission #${confirmReject?.id ?? ''}`}
            >
              Cancel
            </Button>
            <Button
              variant="accent"
              onClick={() => void reject()}
              loading={working}
              disabled={working || !rejectReason.trim() || !canDo('srt-reject')}
              title={canDo('srt-reject') ? undefined : 'Not permitted for your role'}
              className="bg-red-600 text-white hover:bg-red-700"
              aria-label={`Confirm rejection of breakdown submission #${confirmReject?.id ?? ''}`}
            >
              Reject submission
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function BreakdownClaimDetailView({
  claim,
  working,
  canDo = () => true,
  onApprove,
  onReject,
}: {
  claim: BreakdownClaimDetail;
  working: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info
          label="Vehicle"
          value={`${claim.vehicleNumber ?? '—'} · ${claim.vehicleModel ?? '—'}`}
        />
        <Info label="Company" value={claim.company ?? '—'} />
        <Info label="Job ref" value={claim.jobRef ?? '—'} />
        <Info label="Incident type" value={claim.incidentType ?? '—'} />
        <Info label="SRT" value={claim.runnerName ?? '—'} />
        <Info label="SRT phone" value={claim.runnerPhone ?? '—'} />
      </div>

      <Section title="Incident">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info label="Activation date" value={claim.activationDate ?? '—'} />
          <Info label="Activation time" value={claim.activationTime ?? '—'} />
          <Info label="Call taken by" value={claim.callTakenBy ?? '—'} />
          <Info label="Location" value={claim.location ?? '—'} span={2} />
          <Info
            label="Breakdown details"
            value={claim.breakdownDetails ?? '—'}
            span={2}
          />
          <Info label="Remarks" value={claim.remarks ?? '—'} span={2} />
        </div>
      </Section>

      <Section title="Caller">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info label="Caller name" value={claim.callerName ?? '—'} />
          <Info label="Caller HP" value={claim.callerHp ?? '—'} />
        </div>
      </Section>

      <Section title="Customer services">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info
            label="Needs replacement"
            value={claim.needsReplacement ? 'YES' : 'NO'}
          />
        </div>
      </Section>

      {(claim.workshop ||
        claim.accidentTo ||
        claim.towingVendor ||
        claim.towPhone) && (
        <Section title="Workshop information">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Workshop" value={claim.workshop ?? '—'} />
            <Info label="Accident to" value={claim.accidentTo ?? '—'} />
            <Info label="Towing vendor" value={claim.towingVendor ?? '—'} />
            <Info label="Tow phone" value={claim.towPhone ?? '—'} />
          </div>
        </Section>
      )}

      {claim.breakdownCase && (
        <Section title="Breakdown case">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info
              label="Severity"
              value={claim.breakdownCase.severity ?? '—'}
            />
            <Info
              label="Urgency"
              value={claim.breakdownCase.urgency ?? '—'}
            />
            <Info
              label="Tow required"
              value={claim.breakdownCase.towRequired ? 'YES' : 'NO'}
            />
            <Info
              label="Customer"
              value={claim.breakdownCase.customerName ?? '—'}
            />
            <Info
              label="Reported"
              value={formatDateTime(claim.breakdownCase.reportedAt)}
            />
            <Info
              label="Resolved"
              value={formatDateTime(claim.breakdownCase.resolvedAt)}
            />
            <Info
              label="Summary"
              value={claim.breakdownCase.summary ?? '—'}
              span={2}
            />
          </div>
        </Section>
      )}

      {claim.approvalStatus === 'PENDING' ? (
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button
            variant="outline"
            onClick={onReject}
            disabled={working || !canDo('srt-reject')}
            title={canDo('srt-reject') ? undefined : 'Not permitted for your role'}
            aria-label={`Reject breakdown submission #${claim.id}`}
          >
            Reject
          </Button>
          <Button
            variant="accent"
            onClick={onApprove}
            loading={working}
            disabled={working || !canDo('srt-approve')}
            title={canDo('srt-approve') ? undefined : 'Not permitted for your role'}
            aria-label={`Approve breakdown submission #${claim.id}`}
          >
            Approve
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
          <StatusBadge status={claim.approvalStatus} />
          {claim.rejectionReason && (
            <p className="mt-2 text-xs text-red-700">
              <span className="font-semibold">Reason:</span>{' '}
              {claim.rejectionReason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-neutral-100 bg-white p-4">
      <h4 className="label-section">{title}</h4>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Info({
  label,
  value,
  span,
}: {
  label: string;
  value: string;
  span?: number;
}) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-[10px] font-semibold uppercase tracking-section text-neutral-400">
        {label}
      </div>
      <div className="text-sm text-neutral-700">{value}</div>
    </div>
  );
}

function formatDateTime(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}
