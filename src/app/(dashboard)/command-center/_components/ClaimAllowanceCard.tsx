'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';

interface ClaimSubmission {
  id: number;
  submittedBy: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  overtimeStart: string | null;
  overtimeEnd: string | null;
  overtimeHours: number | null;
  overtimeReason: string | null;
  approvalStatus: string | null;
  approvedByName: string | null;
  rejectionReason: string | null;
  submittedAt: string | null;
  source: string | null;
}

function fmtAt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

function fmtMoney(n: number | null): string {
  return n == null ? '—' : `$${n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Small labelled value cell inside a submission row. */
function ClaimCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-400">{label}</span>
      <span className="text-xs text-neutral-700 tabular-nums">{children}</span>
    </div>
  );
}

/**
 * Claim / Allowance — read-only mirror of the mobile form's claim section
 * (fc_runner_submissions) so Finance can see what each CCR/SRT claimed on a
 * job without leaving the Command Center. Approval stays in Incentives →
 * Runner Claims; this card only reports.
 */
export default function ClaimAllowanceCard({
  jobId,
  className = 'mt-4',
}: {
  jobId: string;
  /** Outer spacing — defaults to the Command Center card stack's mt-4. */
  className?: string;
}) {
  // Collapsed by default, same as CCR/SRT Progress; the query only fires
  // once the CCE actually opens the section.
  const [collapsed, setCollapsed] = useState(true);
  const { data, isLoading, isError } = useQuery<{ success: boolean; data?: ClaimSubmission[] }>({
    queryKey: ['job-claims', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/claims`);
      if (!res.ok) throw new Error('Failed to load claim submissions');
      return res.json();
    },
    staleTime: 30_000,
    enabled: !collapsed,
  });

  const subs = data?.data ?? [];

  return (
    <div className={`${className} rounded-lg border border-neutral-200 overflow-hidden`.trim()}>
      <div className={`bg-neutral-50 px-4 py-2 flex items-center justify-between gap-2 ${collapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-controls={`claim-allowance-${jobId}`}
          className="interactive flex min-w-0 items-baseline gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <svg className={`size-3 shrink-0 self-center text-neutral-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-charcoal">Claim / Allowance</h4>
        </button>
      </div>
      {!collapsed && (
        <div id={`claim-allowance-${jobId}`} className="px-4 py-3">
          {isLoading && <p className="text-xs text-neutral-400">Loading claims…</p>}
          {isError && <p className="text-xs text-red-600">Failed to load claim submissions.</p>}
          {!isLoading && !isError && subs.length === 0 && (
            <p className="text-xs text-neutral-400">No claim submitted yet — the CCR/SRT files it from the mobile form.</p>
          )}
          {subs.length > 0 && (
            <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-white">
              {subs.map((s) => {
                const overtime = s.overtimeStart || s.overtimeEnd
                  ? `${s.overtimeStart ?? '—'} – ${s.overtimeEnd ?? '—'}${s.overtimeHours != null ? ` (${s.overtimeHours}h)` : ''}`
                  : null;
                return (
                  <div key={s.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-xs font-semibold text-charcoal">{s.submittedBy ?? 'Unknown'}</span>
                      <span className="text-[11px] tabular-nums text-neutral-500">{fmtAt(s.submittedAt)}</span>
                      {s.approvalStatus && <StatusBadge status={s.approvalStatus} size="sm" />}
                      {s.approvedByName && (
                        <span className="text-[11px] text-neutral-500">by {s.approvedByName}</span>
                      )}
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
                      <ClaimCell label="No. of Detail ($2)">{s.numDetails ?? '—'}</ClaimCell>
                      <ClaimCell label="Major Job Claim">
                        {s.majorClaimTier
                          ? `${s.majorClaimTier}${s.majorClaimAmount != null ? ` · ${fmtMoney(s.majorClaimAmount)}` : ''}`
                          : '—'}
                      </ClaimCell>
                      <ClaimCell label="Total Trip Allowance">{fmtMoney(s.tripAllowanceTotal)}</ClaimCell>
                      <ClaimCell label="Overtime">{overtime ?? '—'}</ClaimCell>
                    </div>
                    {s.overtimeReason && (
                      <p className="mt-1 text-[11px] italic text-neutral-500">OT: “{s.overtimeReason}”</p>
                    )}
                    {s.rejectionReason && (
                      <p className="mt-1 text-[11px] italic text-red-700/80">Rejected: “{s.rejectionReason}”</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
