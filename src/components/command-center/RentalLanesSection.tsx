'use client';

import { useState, type ReactNode } from 'react';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import type { RentalState } from '@/lib/rentalState';
import BacklogRow, { type BacklogJob } from './BacklogRow';
import RentalStatePill from './RentalStatePill';

/** One lane under the "Open / Close Rental" section. */
export interface RentalLane {
  key: RentalState;
  label: string;
  jobs: BacklogJob[];
}

const DOT: Record<RentalState, string> = {
  OPEN_RENTAL: 'bg-[var(--status-info-fg)]',
  CLOSE_RENTAL: 'bg-[var(--status-success-fg)]',
  SAFEKEEPING: 'bg-[var(--status-warning-fg)]',
};

/**
 * "Open / Close Rental" backlog section: one collapsible band holding the
 * three user-chosen lanes — Open Rental, Close Rental, Safekeeping Vehicle —
 * each with its own count. A row's pill comes from its lane. Assigning a
 * replacement moves an Open Rental job to Close Rental (server side).
 */
export default function RentalLanesSection({
  lanes,
  openSignal = 0,
  expandedId = null,
  renderExpanded,
  renderAction,
  onJobClick,
}: {
  lanes: RentalLane[];
  openSignal?: number;
  expandedId?: string | null;
  renderExpanded?: (jobId: string) => ReactNode;
  renderAction: (job: BacklogJob) => ReactNode;
  onJobClick?: (jobId: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  // Force-open on KPI card click (adjust-state-during-render + seen-guard).
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  const getFresh = useFreshRegistry();
  const total = lanes.reduce((n, l) => n + l.jobs.length, 0);
  const panelId = 'backlog-panel-open-close-rental';

  return (
    <section id="backlog-open-rental" className="scroll-mt-20">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls={panelId}
        className={`interactive flex w-full items-center justify-between gap-3 rounded-t-md border-b-[3px] border-[var(--color-gb-gold)] px-4 py-2.5 text-left bg-[var(--color-band-bg)] text-[var(--color-band-fg)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg className={`size-4 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold tracking-tight leading-tight">Open / Close Rental</h3>
            <p className="text-xs leading-tight opacity-80">Open Rental · Close Rental · Safekeeping Vehicle</p>
          </div>
        </div>
        <span className="rounded-full px-2 py-0.5 text-xs font-bold tabular-nums bg-neutral-200 text-charcoal">{total}</span>
      </button>

      {collapsed ? null : (
        <div id={panelId} className="rounded-b-xl border border-t-0 border-neutral-200 bg-white">
          {lanes.map((lane) => (
            <div key={lane.key} id={`backlog-lane-${lane.key.toLowerCase().replace('_', '-')}`} className="border-t border-neutral-100 first:border-t-0">
              <div className="flex items-center justify-between bg-[var(--color-cream)]/60 px-3 py-1.5">
                <span className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-label text-neutral-600">
                  <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT[lane.key]}`} />
                  {lane.label}
                </span>
                <span className="font-mono text-2xs font-bold tabular-nums text-neutral-500">{lane.jobs.length}</span>
              </div>
              {lane.jobs.length === 0 ? (
                <p className="px-3 py-2 text-xs italic text-neutral-400">No {lane.label.toLowerCase()} jobs</p>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {lane.jobs.map((j) => (
                    <BacklogRow
                      key={j.id}
                      job={j}
                      isExpanded={expandedId === j.id}
                      glow={glowClass(getFresh('detailing', j.id))}
                      pill={<RentalStatePill timeSlot={lane.key} replacementVehicle={j.replacementVehicle} />}
                      // react-doctor-disable-next-line react-doctor/no-render-in-render -- renderAction is a render-prop from the rail; each call site picks its own per-row action UI
                      action={renderAction(j)}
                      onJobClick={onJobClick}
                      renderExpanded={renderExpanded}
                    />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
