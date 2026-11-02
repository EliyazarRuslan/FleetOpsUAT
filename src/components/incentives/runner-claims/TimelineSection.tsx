'use client';

import type { ClaimTimeline } from './types';

export default function TimelineSection({ t }: { t: ClaimTimeline }) {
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
    <section className="rounded-xl border border-neutral-100 bg-surface-raised p-4">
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
                {!isLast && <span className="mt-1 flex-1 w-px bg-neutral-200 csp-static-e8441cfc61bd"  />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-ink">{it.title}</p>
                {it.who && (
                  <p className="text-xs text-neutral-600">by {it.who}</p>
                )}
                {it.when && (
                  <p
                    className="mt-0.5 text-2xs uppercase tracking-section text-neutral-400"
                    suppressHydrationWarning
                  >
                    {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
                    {new Date(it.when).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Singapore',
                    })}
                  </p>
                )}
                {it.note && (
                  <p className="mt-1 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2 py-1 text-xs text-[var(--status-danger-fg)]">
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
