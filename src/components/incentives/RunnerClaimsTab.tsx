'use client';

import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import StatCard from '@/components/ui/StatCard';
import { formatCurrency } from '@/lib/utils';

interface ClaimListRow {
  id: number;
  jobId: string;
  submittedAt: string;
  approvalStatus: string;
  tripAllowanceTotal: number | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  ccrEmail: string | null;
  token: string | null;
  source?: string;
  vehicleNumber: string | null;
  company: string | null;
  jobDate: string | null;
  detailId: string | null;
  jobPic: string | null;
  runnerName: string | null;
  photoCount: number;
  vehExpenseAmount: number | null;
  rplExpenseAmount: number | null;
}

interface ClaimTimeline {
  linkSentAt: string | null;
  linkSentByName: string | null;
  linkSentByEmail: string | null;
  submittedAt: string | null;
  submittedByEmail: string | null;
  submittedByRunnerName: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approvedByEmail: string | null;
  approvalStatus: string;
  rejectionReason: string | null;
}

interface ClaimDetail {
  id: number;
  jobId: string;
  submittedAt: string;
  approvalStatus: string;
  rejectionReason: string | null;
  timeline?: ClaimTimeline;
  startTime: string | null;
  endTime: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  obuNumber: string | null;
  mileage: number | null;
  vehExpenseDeclared: boolean;
  vehExpenseAmount: number | null;
  vehExpenseRemarks: string | null;
  rplExpenseDeclared: boolean;
  rplExpenseAmount: number | null;
  rplExpenseRemarks: string | null;
  rplVehLocationFinal: string | null;
  rplCleanliness: string | null;
  ccrEmail: string | null;
  job: {
    vehicleNumber: string | null;
    vehicleModel: string | null;
    company: string | null;
    address: string | null;
    jobDate: string | null;
    detailId: string | null;
    jobPic: string | null;
    jobTiming: string | null;
    username: string | null;
    contactNumber: string | null;
    userEmail: string | null;
    rplVehLocation: string | null;
    replacementVehicle: string | null;
    replacementVehicleModel: string | null;
    jobRemarks: string | null;
    runnerName: string | null;
    runnerPhone: string | null;
  };
  photos: Array<{ id: number; kind: string; mimeType: string | null; sizeBytes: number | null }>;
}

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/filter/modal state; each useState has independent lifecycle (data fetch vs. UI toggles)
export default function RunnerClaimsTab() {
  // TODO: refactor to useReducer (8 useState — mixed list/selection/reject-flow concerns)
  const [rows, setRows] = useState<ClaimListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string>('PENDING');
  const [selected, setSelected] = useState<ClaimDetail | null>(null);
  const [actionError, setActionError] = useState('');
  const [confirmReject, setConfirmReject] = useState<ClaimDetail | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const res = await fetch(`/api/runner/submissions?${params}`);
      const json = await res.json();
      if (json.success) setRows(json.data);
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
      const res = await fetch(`/api/runner/submissions/${id}`);
      const json = await res.json();
      if (json.success) setSelected(json.data);
      else setActionError(json.error || 'Failed to load claim');
    } catch {
      setActionError('Failed to load claim');
    }
  }

  async function approve(id: number): Promise<void> {
    setWorking(true);
    setActionError('');
    try {
      const res = await fetch(`/api/runner/submissions/${id}/approve`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Approve failed');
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
      const res = await fetch(`/api/runner/submissions/${confirmReject.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Reject failed');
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
    totalPending: rows
      .filter((r) => r.approvalStatus === 'PENDING')
      .reduce((s, r) => s + (r.tripAllowanceTotal ?? 0), 0),
  };

  const columns: ResponsiveColumn<ClaimListRow>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (r) => (
        <div>
          <div className="font-mono text-sm font-bold text-neutral-800">{r.vehicleNumber ?? '—'}</div>
          <div className="text-xs text-neutral-500">{r.company ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'runner',
      header: 'CCR',
      cell: (r) => (
        <div className="text-sm">
          <div>{r.runnerName ?? '—'}</div>
          <div className="text-xs text-neutral-500">{r.ccrEmail ?? '—'}</div>
        </div>
      ),
      hideOnMd: true,
    },
    {
      key: 'detail',
      header: 'Detail #',
      cell: (r) => (
        <span className="font-mono text-xs text-neutral-600">{r.detailId ?? '—'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'total',
      header: 'Total',
      cell: (r) => (
        <span className="font-mono font-semibold text-neutral-800">
          {r.tripAllowanceTotal != null ? formatCurrency(r.tripAllowanceTotal) : '—'}
        </span>
      ),
    },
    {
      key: 'photos',
      header: 'Photos',
      cell: (r) => (
        <span className="inline-flex items-center gap-1 text-xs text-neutral-600">
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
          </svg>
          {r.photoCount}
        </span>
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
          aria-label={`Review claim #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      ),
    },
  ];

  const mobileCard = (r: ClaimListRow) => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono font-bold text-sm text-neutral-900">{r.vehicleNumber ?? '—'}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{r.company ?? '—'}</p>
          <p className="mt-0.5 text-[11px] text-neutral-400">
            CCR: {r.runnerName ?? '—'} · {r.photoCount} photo{r.photoCount === 1 ? '' : 's'}
          </p>
        </div>
        <StatusBadge status={r.approvalStatus} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="font-mono text-sm font-bold text-neutral-900">
          {r.tripAllowanceTotal != null ? formatCurrency(r.tripAllowanceTotal) : '—'}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void openDetail(r.id)}
          aria-label={`Review claim #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <StatCard title="Pending" value={stats.pending} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Pending total" value={formatCurrency(stats.totalPending)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
          <span>{actionError}</span>
          <Button variant="ghost" size="compact" onClick={() => setActionError('')} className="shrink-0 text-red-400 hover:text-red-600" aria-label="Dismiss error">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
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

      <ResponsiveTable<ClaimListRow>
        data={rows}
        columns={columns}
        rowKey={(r) => String(r.id)}
        mobileCard={mobileCard}
        loading={loading}
        emptyTitle="No runner claims"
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
              Claim #{selected.id} · {selected.job.vehicleNumber ?? '—'}
            </h2>
          ) : undefined
        }
      >
        {selected && (
          <div className="px-6 py-5">
            <ClaimDetailView
              claim={selected}
              working={working}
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
        header={<h2 className="text-base font-semibold text-neutral-900">Reject claim</h2>}
      >
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-neutral-600">Reason is shown to runner.</p>
          <textarea
            aria-label="Rejection reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="e.g. Expense receipt unclear — please resubmit with clearer photo."
            className="w-full resize-y rounded-md border border-neutral-200 bg-white p-3 text-sm"
          />
          <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
            <Button
              variant="outline"
              onClick={() => setConfirmReject(null)}
              disabled={working}
              aria-label={`Cancel rejection of claim #${confirmReject?.id ?? ''}`}
            >
              Cancel
            </Button>
            <Button
              variant="accent"
              onClick={() => void reject()}
              loading={working}
              disabled={working || !rejectReason.trim()}
              className="bg-red-600 text-white hover:bg-red-700"
              aria-label={`Confirm rejection of claim #${confirmReject?.id ?? ''} · ${confirmReject?.job.vehicleNumber ?? 'Unknown vehicle'}`}
            >
              Reject claim
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function ClaimDetailView({
  claim,
  working,
  onApprove,
  onReject,
}: {
  claim: ClaimDetail;
  working: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Vehicle" value={`${claim.job.vehicleNumber ?? '—'} · ${claim.job.vehicleModel ?? '—'}`} />
        <Info label="Company" value={claim.job.company ?? '—'} />
        <Info label="Date" value={formatJobDate(claim.job.jobDate)} />
        <Info label="Detail No." value={claim.job.detailId ?? '—'} />
        <Info label="CCR" value={claim.job.runnerName ?? '—'} />
        <Info label="CCR phone" value={claim.job.runnerPhone ?? '—'} />
        <Info label="CCR email" value={claim.ccrEmail ?? '—'} />
        <Info label="Job PIC" value={claim.job.jobPic ?? '—'} />
      </div>

      {claim.timeline && <TimelineSection t={claim.timeline} />}

      <Section title="Trip">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info label="Start time" value={claim.startTime ?? '—'} />
          <Info label="End time" value={claim.endTime ?? '—'} />
          <Info label="No. of details" value={String(claim.numDetails ?? 0)} />
          <Info
            label="Major claim"
            value={claim.majorClaimTier ? `${claim.majorClaimTier} · $${claim.majorClaimAmount?.toFixed(2)}` : '—'}
          />
          <Info label="OBU" value={claim.obuNumber ?? '—'} />
          <Info label="Mileage" value={claim.mileage != null ? String(claim.mileage) : '—'} />
        </div>
        <div className="mt-3 rounded-xl border border-[var(--color-primary)]/30 bg-[var(--color-primary-50)] px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="label-section text-[var(--color-neutral-700)]">Trip allowance</span>
            <span className="font-mono text-lg font-extrabold">${claim.tripAllowanceTotal?.toFixed(2) ?? '0.00'}</span>
          </div>
        </div>
      </Section>

      <Section title="Vehicle expense">
        {claim.vehExpenseDeclared ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Amount" value={claim.vehExpenseAmount != null ? formatCurrency(claim.vehExpenseAmount) : '—'} />
            <Info label="Remarks" value={claim.vehExpenseRemarks ?? '—'} span={2} />
          </div>
        ) : (
          <p className="text-sm text-neutral-400">No expense declared.</p>
        )}
      </Section>

      {claim.job.replacementVehicle && (
        <Section title={`Replacement · ${claim.job.replacementVehicle}`}>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Location" value={claim.rplVehLocationFinal ?? '—'} />
            <Info label="Cleanliness" value={claim.rplCleanliness ?? '—'} />
          </div>
          {claim.rplExpenseDeclared && (
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <Info label="Expense" value={claim.rplExpenseAmount != null ? formatCurrency(claim.rplExpenseAmount) : '—'} />
              <Info label="Remarks" value={claim.rplExpenseRemarks ?? '—'} span={2} />
            </div>
          )}
        </Section>
      )}

      <Section title={`Photos (${claim.photos.length})`}>
        <div className="grid grid-cols-2 gap-3">
          {claim.photos.map((p) => (
            <a
              key={p.id}
              href={`/api/runner/submission-photos/${p.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo served by authenticated API route; cannot use next/image optimization */}
              <img
                src={`/api/runner/submission-photos/${p.id}`}
                alt={p.kind}
                className="aspect-square w-full rounded-lg border border-neutral-200 object-cover"
              />
              <p className="mt-1 text-[11px] uppercase tracking-section text-neutral-500">{p.kind.replace(/_/g, ' ')}</p>
            </a>
          ))}
        </div>
      </Section>

      {claim.approvalStatus === 'PENDING' ? (
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button
            variant="outline"
            onClick={onReject}
            disabled={working}
            aria-label={`Reject claim #${claim.id} · ${claim.job.vehicleNumber ?? 'Unknown vehicle'}`}
          >
            Reject
          </Button>
          <Button
            variant="accent"
            onClick={onApprove}
            loading={working}
            disabled={working}
            aria-label={`Approve claim #${claim.id} · ${claim.job.vehicleNumber ?? 'Unknown vehicle'}`}
          >
            Approve
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
          <StatusBadge status={claim.approvalStatus} />
          {claim.rejectionReason && (
            <p className="mt-2 text-xs text-red-700">
              <span className="font-semibold">Reason:</span> {claim.rejectionReason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-100 bg-white p-4">
      <h4 className="label-section">{title}</h4>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function TimelineSection({ t }: { t: ClaimTimeline }) {
  const items: Array<{
    tone: 'neutral' | 'info' | 'success' | 'danger' | 'pending';
    title: string;
    who: string | null;
    when: string | null;
    note?: string | null;
  }> = [];

  items.push({
    tone: 'neutral',
    title: 'CCR/SRT link sent',
    who: t.linkSentByName || t.linkSentByEmail || '—',
    when: t.linkSentAt,
  });

  items.push({
    tone: 'info',
    title: 'Claim submitted',
    who: t.submittedByRunnerName || t.submittedByEmail || '—',
    when: t.submittedAt,
  });

  if (t.approvalStatus === 'PENDING') {
    items.push({
      tone: 'pending',
      title: 'Pending manager review',
      who: null,
      when: null,
    });
  } else if (t.approvalStatus === 'APPROVED') {
    items.push({
      tone: 'success',
      title: 'Approved',
      who: t.approvedByName || t.approvedByEmail || '—',
      when: t.approvedAt,
    });
  } else if (t.approvalStatus === 'REJECTED') {
    items.push({
      tone: 'danger',
      title: 'Rejected',
      who: t.approvedByName || t.approvedByEmail || '—',
      when: t.approvedAt,
      note: t.rejectionReason,
    });
  }

  return (
    <section className="rounded-xl border border-neutral-100 bg-white p-4">
      <h4 className="label-section">Timeline</h4>
      <ol className="mt-3 space-y-3">
        {items.map((it, idx) => {
          const dotCls =
            it.tone === 'success'
              ? 'bg-emerald-500'
              : it.tone === 'danger'
                ? 'bg-red-500'
                : it.tone === 'info'
                  ? 'bg-sky-500'
                  : it.tone === 'pending'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-neutral-300';
          const isLast = idx === items.length - 1;
          return (
            <li key={it.title} className="relative flex items-start gap-3 pb-3 last:pb-0">
              <div className="relative flex flex-col items-center">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${dotCls}`} />
                {!isLast && <span className="mt-1 flex-1 w-px bg-neutral-200" style={{ minHeight: 16 }} />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-neutral-800">{it.title}</p>
                {it.who && (
                  <p className="text-xs text-neutral-600">by {it.who}</p>
                )}
                {it.when && (
                  <p
                    className="mt-0.5 text-[11px] uppercase tracking-section text-neutral-400"
                    suppressHydrationWarning
                  >
                    {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
                    {new Date(it.when).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                )}
                {it.note && (
                  <p className="mt-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">
                    {it.note}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function formatJobDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function Info({ label, value, span }: { label: string; value: string; span?: number }) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-[10px] font-semibold uppercase tracking-section text-neutral-400">{label}</div>
      <div className="text-sm text-neutral-700">{value}</div>
    </div>
  );
}
