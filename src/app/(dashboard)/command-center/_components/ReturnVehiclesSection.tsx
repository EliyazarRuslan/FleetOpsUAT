'use client';

import { Fragment, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { todaySg, sgDateString } from '@/lib/sgTime';
import DispatchToMobileModal from '@/components/recoveries/DispatchToMobileModal';
import type { DetailingJob, ReturnedJob, SendTarget } from '../_lib/types';
import { SLOT_META } from '../_lib/constants';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
  visitDotState,
  type WorkshopScopePair,
} from '../_lib/workshopScopes';
import JobDetailExpanded from './JobDetailExpanded';

interface Props {
  jobs: ReturnedJob[];
  date: string;
  /** Reopen — status back to PENDING so the job returns to its slot panel. */
  handleSave: (id: string, key: string, value: string) => void;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  setSendTarget: (t: SendTarget | null) => void;
  setConfirmRevoke: (
    s: { job: DetailingJob; timeSlot: string; mode: 'REASSIGN' | 'CANCEL' } | null,
  ) => void;
  /** Bump to force the panel open (Ready To Return KPI card click). */
  openSignal?: number;
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' });
  } catch {
    return '—';
  }
}

/** Whole days since the job entered Ready To Return, day-granular (entry day
 *  = Day 1). Same midnight-diff approach as the Wait List aging badge. */
function rtrDayNumber(iso: string | null): number | null {
  if (!iso) return null;
  const start = new Date(iso);
  if (isNaN(start.getTime())) return null;
  // Day granularity in SGT, matching the Wait List aging badge — the local
  // day would be off by one through the SGT morning on a UTC-rendered host.
  const startMid = new Date(`${sgDateString(start)}T00:00:00Z`).getTime();
  const todayMid = new Date(`${todaySg()}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((todayMid - startMid) / 86_400_000)) + 1;
}

/**
 * Two-dot readout for the "Returning of Vehicle" visit: started, then
 * completed. Same dot vocabulary as ScopeProgress — gold for live progress,
 * emerald for done, neutral for not-yet. Each dot carries its own title so
 * the state is never colour-only.
 */
function VisitDots({ pair }: { pair: WorkshopScopePair }) {
  const { started, completed } = visitDotState(pair);
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Dot on={started} onLabel="Started" offLabel="Not started" onTone="bg-[var(--color-primary)]" />
      <Dot on={completed} onLabel="Completed" offLabel="Not completed" onTone="bg-emerald-500" />
    </span>
  );
}

function Dot({ on, onLabel, offLabel, onTone }: { on: boolean; onLabel: string; offLabel: string; onTone: string }) {
  const label = on ? onLabel : offLabel;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`size-1.5 shrink-0 rounded-full ${on ? onTone : 'bg-neutral-300'}`}
    />
  );
}

/**
 * Ready To Return Vehicles — jobs flagged READY_RETURN (Ready to Return
 * button on a workshop row) plus the day's COMPLETED returns (Return Vehicle
 * button). Mirrors the Wait List band styling: dark collapsible header +
 * count badge. Rows expand into the same full job-detail panel as slot rows.
 */
export default function ReturnVehiclesSection({
  jobs,
  date,
  handleSave,
  expandedId,
  setExpandedId,
  setSendTarget,
  setConfirmRevoke,
  openSignal = 0,
}: Props) {
  const [collapsed, setCollapsed] = useState(false);
  // Force-open when the KPI card is clicked (adjust-state-during-render with
  // a seen-guard — same pattern as the planner page's deep-link handling).
  const [seenOpenSignal, setSeenOpenSignal] = useState(openSignal);
  if (openSignal !== seenOpenSignal) {
    setSeenOpenSignal(openSignal);
    if (collapsed) setCollapsed(false);
  }
  const [dispatchTarget, setDispatchTarget] = useState<{
    jobId: string;
    vehicleNumber: string | null;
  } | null>(null);

  return (
    <div>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls="return-vehicles-panel"
        className={`flex w-full items-center justify-between gap-3 rounded-t-md bg-[var(--color-band-bg)] px-4 py-2.5 text-[var(--color-band-fg)] border border-neutral-200 border-b-[3px] border-b-[var(--color-gb-gold)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="font-display text-sm font-semibold tracking-tight">Ready To Return Vehicles</h2>
        </div>
        <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold tabular-nums">{jobs.length}</span>
      </button>

      {!collapsed && (
        <div id="return-vehicles-panel" className="border border-t-0 border-neutral-200 rounded-b-xl overflow-x-auto bg-white">
          {jobs.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm italic text-neutral-400">
              Nothing here yet. Press Ready to Return on a workshop row (or Return Vehicle on a job) and the vehicle appears here.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="label-th w-32 p-3 text-left">Vehicle</th>
                  <th className="label-th p-3 text-left">Company</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Workshop</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Job Scope</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">CCR/SRT</th>
                  <th className="label-th w-20 p-3 text-left">Slot</th>
                  <th className="label-th w-28 p-3 text-left">Status</th>
                  <th className="label-th hidden w-28 p-3 text-left lg:table-cell">By</th>
                  <th className="label-th w-20 p-3 text-left">Time</th>
                  <th className="label-th w-24 p-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {jobs.map((j) => {
                  const isExpanded = expandedId === j.id;
                  const slotKey = j.timeSlot || '0930';
                  const slotLabel = SLOT_META.find((m) => m.key === slotKey)?.label ?? slotKey;
                  // Optimistic cache may hold workshopScopes as a JSON string.
                  const pairs = normalizeWorkshopScopes(j.workshopScopes);
                  return (
                    <Fragment key={j.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                        onClick={() => setExpandedId(isExpanded ? null : j.id)}
                      >
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="min-w-0 leading-tight">
                              <span className="block text-sm font-semibold text-charcoal">{j.vehicleNumber || '—'}</span>
                              {j.vehicleModel && <span className="block max-w-[120px] truncate text-xs text-neutral-400">{j.vehicleModel}</span>}
                              {(() => {
                                const day = rtrDayNumber(j.readyReturnAt);
                                if (day == null) return null;
                                // Red from Day 4 — pending return >3 days (mirrors the RTR_AGED SLA rule).
                                const tone = day >= 4 ? 'bg-red-100 text-red-800' : 'bg-neutral-100 text-neutral-600';
                                return (
                                  <span
                                    className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${tone}`}
                                    title={`Ready to Return since ${new Date(j.readyReturnAt!).toLocaleDateString('en-SG', { timeZone: 'Asia/Singapore' })} — removed from this list after 60 days`}
                                  >
                                    Day {day}
                                  </span>
                                );
                              })()}
                            </span>
                          </span>
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2.5 text-neutral-600" title={j.company ?? ''}>{j.company || '—'}</td>
                        <td className="hidden max-w-[140px] px-3 py-2.5 text-neutral-600 lg:table-cell">
                          {pairs.length === 0 ? (j.sendToWorkshop || '—') : (
                            <div className="space-y-0.5">
                              {pairs.map((p, pi) => (
                                <div key={pi} className="truncate leading-tight">{p.workshop || '—'}</div> // react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2.5 text-neutral-600 lg:table-cell">
                          {pairs.length === 0 ? (j.jobScope || '—') : (
                            <div className="space-y-0.5">
                              {pairs.map((p, pi) => (
                                <div key={pi} className="leading-tight">{p.scope || '—'}</div> // react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
                              ))}
                            </div>
                          )}
                        </td>
                        {/* CCR/SRT — line-aligned with the Workshop/Job Scope columns */}
                        <td className="hidden max-w-[160px] px-3 py-2.5 lg:table-cell">
                          {pairs.length === 0 ? <span className="text-neutral-300">—</span> : (
                            <div className="space-y-0.5">
                              {pairs.map((p, pi) => (
                                <div key={pi} className="flex items-center gap-1.5 truncate leading-tight" title={p.ccr?.trim() || undefined}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array */}
                                  {/* Collect-back leg only: how far the CCR has got on the return visit. */}
                                  {isReturnVehicleScope(p.scope) && <VisitDots pair={p} />}
                                  {p.ccr?.trim() ? (
                                    <span className="truncate text-[10px] font-extrabold uppercase tracking-label text-charcoal">{p.ccr.trim()}</span>
                                  ) : (
                                    <span className="text-neutral-300">—</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-neutral-500">{j.timeSlot || '—'}</td>
                        <td className="px-3 py-2.5">
                          <StatusBadge tone={j.status === 'COMPLETED' ? 'success' : 'warning'} size="sm">
                            {j.status === 'COMPLETED' ? 'Completed' : 'Ready to Return'}
                          </StatusBadge>
                        </td>
                        <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{j.completedBy || '—'}</td>
                        <td className="px-3 py-2.5 tabular-nums text-neutral-500">{fmtTime(j.completedAt)}</td>
                        <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleSave(j.id, 'status', 'PENDING')}
                            className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50"
                            title="Reopen — job goes back to its slot"
                            aria-label={`Reopen job ${j.vehicleNumber ?? ''}`}
                          >
                            Reopen
                          </button>
                        </td>
                      </tr>

                      {/* ── Expanded detail row — same panel as slot rows ── */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} className="p-0" onClick={(e) => e.stopPropagation()}>
                            <JobDetailExpanded
                              job={j}
                              date={date}
                              slotKey={slotKey}
                              slotLabel={slotLabel}
                              handleSave={handleSave}
                              setSendTarget={setSendTarget}
                              setConfirmRevoke={setConfirmRevoke}
                              onDispatch={setDispatchTarget}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {dispatchTarget && (
        <DispatchToMobileModal
          caseId={dispatchTarget.jobId}
          dispatchPath={`/api/detailing/${dispatchTarget.jobId}/dispatch`}
          vehicleNumber={dispatchTarget.vehicleNumber}
          title="Dispatch Detailing Job"
          invalidateKeys={[['command-center'], ['detailing']]}
          onClose={() => setDispatchTarget(null)}
        />
      )}
    </div>
  );
}
