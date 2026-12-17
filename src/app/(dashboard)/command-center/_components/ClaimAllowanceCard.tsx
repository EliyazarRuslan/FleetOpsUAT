'use client';

import { fmtMoney } from '@/lib/format/number';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';
import AmendClaimDialog from './AmendClaimDialog';
import ClaimSubmissionRow from './ClaimSubmissionRow';
import { useJobSameTrip, SAME_TRIP_UNAVAILABLE } from '../_lib/useSameTrip';
import EarlyJobClaimNote from './early-jobs/EarlyJobClaimNote';

/**
 * Claim / Allowance — mirror of the mobile form's claim section
 * (fc_runner_submissions) so a CCE can see what each CCR/SRT claimed on a
 * job, how it was amended and why, without leaving the Command Center. A CCE
 * holding incentives:ccr-amend can amend the No. of Detail with a reason;
 * Traffic (detailing:authorize-early-start) restores / untags the Early Job $25 here;
 * approval stays in Incentives → Runner Claims.
 */
export default function ClaimAllowanceCard({
  jobId,
  jobLabel,
  className = '',
}: {
  jobId: string;
  /** Job reference for the amend dialog header; falls back to the id. */
  jobLabel?: string;
  /** Extra classes for the card (grid placement, spacing). */
  className?: string;
}) {
  // Collapsed by default, same as CCR/SRT Progress; the query only fires
  // once the CCE actually opens the section.
  const [collapsed, setCollapsed] = useState(true);
  const [amending, setAmending] = useState<ClaimReport | null>(null);
  const { canDo } = useModulePermissions('incentives');
  const canAmend = canDo('ccr-amend');
  const canDecideEarlyJob = useModulePermissions('detailing').canDo('authorize-early-start');
  const { data, isLoading, isError } = useQuery<{ success: boolean; data?: ClaimSubmission[] }>({
    queryKey: ['job-claims', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/claims`);
      if (!res.ok) throw new Error('Failed to load claim submissions');
      return res.json();
    },
    staleTime: 10_000,
    refetchOnWindowFocus: true,
    enabled: !collapsed,
  });

  const subs = data?.data ?? [];
  // Shares the Same trip card's query (no extra fetch): this job's claims set to $0 as a follower.
  const trip = useJobSameTrip(jobId).data;
  const sameTripZero = !!trip && trip !== SAME_TRIP_UNAVAILABLE
    && trip.members.some((m) => m.isSelf && m.claims.some((c) => c.state === 'SAME_TRIP_ZERO'));

  return (
    // flat-allow: this card is shared with the completed-case drawer, where it stays a card; flat CSS strips it on flat pages
    <section className={`cc-card flat-section overflow-hidden ${className}`.trim()}>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={`claim-allowance-${jobId}`}
        className={`flat-toggle interactive dashboard-touch flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${collapsed ? '' : 'border-b border-[var(--color-warm-border)]'}`}
      >
        <span aria-hidden="true" className="cc-chevron">
          <svg className={`size-3.5 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
          </svg>
        </span>
        <h4 className="cc-section-title">Claim and allowance</h4>
        {sameTripZero && <span className="cc-pill" data-tone="muted">Same trip — {fmtMoney(0)}</span>}
        <span className="ml-auto text-xs text-neutral-500">From the phone · read only</span>
      </button>
      {!collapsed && (
        <div id={`claim-allowance-${jobId}`} className="flat-toggle-body px-4 py-3">
          {isLoading && <p className="text-sm text-neutral-500">Loading claims…</p>}
          {isError && <p className="text-sm text-[var(--status-danger-fg)]">Failed to load claim submissions.</p>}
          {!isLoading && !isError && subs.length === 0 && (
            <p className="text-sm text-neutral-500">No claim submitted yet — the CCR/SRT files it from the mobile form.</p>
          )}
          {subs.length > 0 && (
            // flat-allow: shared with the drawer; flat CSS turns this into plain rows
            <div className="flat-rows flat-unbox divide-y divide-[var(--color-warm-border)] rounded-lg border border-[var(--color-warm-border)] bg-surface-raised">
              {subs.map((s) => (
                <ClaimSubmissionRow key={s.id} s={s} canAmend={canAmend} onAmend={setAmending} />
              ))}
            </div>
          )}
          <EarlyJobClaimNote jobId={jobId} canDecide={canDecideEarlyJob} />
        </div>
      )}
      {amending && (
        <AmendClaimDialog
          key={amending.id}
          jobId={jobId}
          jobLabel={jobLabel}
          report={amending}
          onClose={() => setAmending(null)}
        />
      )}
    </section>
  );
}
