'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';
import AmendClaimDialog from './AmendClaimDialog';
import ClaimSubmissionRow from './ClaimSubmissionRow';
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
  className = 'mt-4',
}: {
  jobId: string;
  /** Job reference for the amend dialog header; falls back to the id. */
  jobLabel?: string;
  /** Outer spacing — defaults to the Command Center card stack's mt-4. */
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

  return (
    <div className={`${className} rounded-lg border border-neutral-200 overflow-hidden`.trim()}>
      <div className={`bg-neutral-50 px-4 py-2 flex items-center justify-between gap-2 ${collapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-controls={`claim-allowance-${jobId}`}
          className="interactive flex min-w-0 items-baseline gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
        >
          <svg className={`size-3 shrink-0 self-center text-neutral-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-ink">Claim / Allowance</h4>
        </button>
      </div>
      {!collapsed && (
        <div id={`claim-allowance-${jobId}`} className="px-4 py-3">
          {isLoading && <p className="text-xs text-neutral-400">Loading claims…</p>}
          {isError && <p className="text-xs text-[var(--status-danger-fg)]">Failed to load claim submissions.</p>}
          {!isLoading && !isError && subs.length === 0 && (
            <p className="text-xs text-neutral-400">No claim submitted yet — the CCR/SRT files it from the mobile form.</p>
          )}
          {subs.length > 0 && (
            <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-surface-raised">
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
    </div>
  );
}
