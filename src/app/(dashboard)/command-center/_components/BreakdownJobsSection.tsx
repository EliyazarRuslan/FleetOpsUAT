'use client';

import { Fragment, useState, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import Spinner from '@/components/ui/spinner';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import JobDetailExpanded from './JobDetailExpanded';
import { SLOT_META } from '../_lib/constants';
import { normalizeWorkshopScopes } from '../_lib/workshopScopes';
import type { BreakdownRow, DetailingJob, SendTarget } from '../_lib/types';

interface BreakdownJobsSectionProps {
  collapsed: boolean;
  onToggle: () => void;
  /** Vehicle number to flash — set when a global-search breakdown hit lands
   *  here (breakdown-lane jobs have no slot-table row to expand). */
  highlightVehicle?: string | null;
}

/** GET /api/detailing?id= — the job in board shape plus the lane it sits in.
 *  The date/slot ride alongside because a case's source job can sit on any
 *  board date, and the detail panel's reschedule controls need both. */
interface JobDetailResponse {
  success: boolean;
  data: { job: DetailingJob; jobDate: string; timeSlot: string };
}

/** Header cells in the desktop table — the expanded row spans all of them. */
const BREAKDOWN_COLUMNS = 13;

function fmtTime(iso: string): string {
  try { return new Date(iso).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' }); } catch { return iso; }
}

function urgencyTone(u: string | null, sev: string): string {
  if (u === 'URGENT' || sev === 'CRITICAL') return 'bg-red-100 text-red-700';
  if (sev === 'HIGH') return 'bg-amber-100 text-amber-700';
  return 'bg-neutral-100 text-neutral-600';
}

function incidentTypeTone(t: string | null): string {
  if (t === 'ACCIDENT') return 'bg-amber-100 text-amber-800 border border-amber-300';
  if (t === 'BREAKDOWN') return 'bg-red-100 text-red-700 border border-red-300';
  return 'bg-neutral-100 text-neutral-500 border border-neutral-300';
}

function incidentTypeLabel(t: string | null): string {
  if (t === 'ACCIDENT') return 'Accident';
  if (t === 'BREAKDOWN') return 'Breakdown';
  return '—';
}

/** Enter/Space activation for a row that doubles as a disclosure control —
 *  the row carries the click target, so keyboard users need the same reach. */
function activateOnKey(activate: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    activate();
  };
}

/** Human label for a lane key; unknown/blank keys read as their raw value so
 *  the panel never claims a job sits somewhere it doesn't. */
function slotLabelOf(key: string): string {
  return SLOT_META.find((m) => m.key === key)?.label ?? key ?? '';
}

interface ExpandedBreakdownJobRowProps {
  jobId: string;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

/**
 * Detail row for an expanded breakdown case — fetches the case's source
 * detailing job by id and renders the same panel the slot tables expand to.
 */
function ExpandedBreakdownJobRow({ jobId, handleSave, setSendTarget }: ExpandedBreakdownJobRowProps) {
  const { data, isLoading, isError, isFetching, refetch } = useQuery<JobDetailResponse>({
    queryKey: ['detailing-job', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <tr>
        <td colSpan={BREAKDOWN_COLUMNS} className="border-t border-neutral-200 bg-white px-4 py-4">
          <div className="flex items-center justify-center"><Spinner size="sm" className="size-5" /></div>
        </td>
      </tr>
    );
  }

  if (isError || !data?.data) {
    return (
      <tr>
        <td colSpan={BREAKDOWN_COLUMNS} className="border-t border-neutral-200 bg-white px-4 py-3 text-center text-xs">
          <span className="text-red-600">Failed to load job details</span>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="interactive ml-2 font-semibold text-charcoal underline underline-offset-2 hover:text-neutral-700 disabled:opacity-60"
          >
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </td>
      </tr>
    );
  }

  const { job, jobDate, timeSlot } = data.data;
  return (
    <tr>
      <td colSpan={BREAKDOWN_COLUMNS} className="p-0" onClick={(e) => e.stopPropagation()}>
        {/* Remount on a reschedule so the panel's date/slot drafts reseed from
            the job's new position instead of holding the pre-move values. */}
        <JobDetailExpanded
          key={`${jobDate}-${timeSlot}`}
          job={job}
          date={jobDate}
          slotKey={timeSlot}
          slotLabel={slotLabelOf(timeSlot)}
          handleSave={handleSave}
          setSendTarget={setSendTarget}
        />
      </td>
    </tr>
  );
}

/**
 * Open-breakdowns panel rendered below the time-slot tables. Shares the
 * `breakdowns-open` query cache with the page-level KPI strip so both stay in
 * sync without an extra fetch. Rows replicated from a detailing job expand
 * into the same detail panel the slot tables use.
 */
export default function BreakdownJobsSection({ collapsed, onToggle, highlightVehicle }: BreakdownJobsSectionProps) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<{ success: boolean; data: BreakdownRow[] }>({
    queryKey: ['breakdowns-open'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?status=OPEN');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const rows = data?.data ?? [];
  const getFresh = useFreshRegistry();
  const hl = (highlightVehicle ?? '').trim().toUpperCase();
  const isHighlighted = (v: string | null | undefined): boolean =>
    hl !== '' && (v ?? '').trim().toUpperCase() === hl;
  const highlightCls = 'bg-amber-50 ring-2 ring-inset ring-[var(--color-primary)]';

  // One row expanded at a time, same as the slot panels.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);

  // Inline edits inside the expanded panel autosave through the same staged
  // buffer the planner uses; the optimistic write lands on the by-id query
  // that feeds the panel.
  const { stage: handleSave } = useStagedEdits({
    queryKey: ['detailing-job'],
    silentSuccess: true,
    patchRow: async (id, fields) => {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
      // A move out of the lane, a status change or a CCR assignment all show
      // up on the board and in the case list too.
      queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
    },
    applyOptimistic: (old, id, field, value) => {
      const res = old as JobDetailResponse | undefined;
      if (!res?.data || res.data.job.id !== id) return old;
      return {
        ...res,
        data: {
          ...res.data,
          job: { ...res.data.job, [field]: value },
          // Reschedule edits move the job itself — keep the panel's date/slot
          // in step so its draft controls don't read the old position.
          ...(field === 'jobDate' ? { jobDate: value } : {}),
          ...(field === 'timeSlot' ? { timeSlot: value } : {}),
        },
      };
    },
  });

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls="breakdown-jobs-panel"
        className={`flex w-full items-center justify-between gap-3 rounded-t-xl bg-red-600 px-4 py-2.5 text-white ${collapsed ? 'rounded-b-xl' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="text-sm font-semibold tracking-wide">Breakdown Jobs</h2>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${rows.length > 0 ? 'bg-white text-red-700' : 'bg-white/25'}`}>
          {isLoading ? '…' : rows.length}
        </span>
      </button>

      {!collapsed && (
        <div id="breakdown-jobs-panel" className="rounded-b-xl border border-t-0 border-neutral-200 bg-white">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Spinner size="sm" className="size-5" />
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-neutral-400 italic">No open breakdowns</div>
          ) : (
            <>
              {/* Mobile card view */}
              <div className="md:hidden divide-y divide-neutral-100">
                {rows.map((b) => (
                  <div key={b.id} className={`px-4 py-3 ${isHighlighted(b.vehicle?.vehicleNumber) ? highlightCls : glowClass(getFresh('breakdown', b.id))}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-charcoal text-sm">{b.vehicle?.vehicleNumber || '—'}</p>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${incidentTypeTone(b.incidentType)}`}>
                            {incidentTypeLabel(b.incidentType)}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                            {b.urgency || b.severity}
                          </span>
                          {b.towRequired && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Tow</span>
                          )}
                        </div>
                        {b.vehicle?.model && (
                          <p className="mt-0.5 truncate text-xs text-neutral-500">{b.vehicle.model}</p>
                        )}
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs text-neutral-400">
                        {b.minutesSinceReport}m
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-neutral-700">{b.summary}</p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                      {b.customerName && <span>{b.customerName}</span>}
                      {b.customerPhone && <span className="font-mono">{b.customerPhone}</span>}
                      {b.location && <span className="truncate">{b.location}</span>}
                      {b.workshopName && <span>WS: {b.workshopName}</span>}
                      {(b.assignedCce || b.vehicle?.cceOwner) && <span>CCE: {b.assignedCce || b.vehicle?.cceOwner}</span>}
                      {b.assignedToUser?.fullName && <span>Assigned: {b.assignedToUser.fullName}</span>}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table view (md+): progressively reveal columns */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-neutral-50/80">
                      <th className="label-th p-3 text-left">Vehicle</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">Model</th>
                      <th className="label-th p-3 text-left">Category</th>
                      <th className="label-th p-3 text-left">Urgency</th>
                      <th className="label-th p-3 text-left">Customer</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">Phone</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">Location</th>
                      <th className="label-th p-3 text-left">Reported</th>
                      <th className="label-th p-3 text-left">Summary</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">Workshop</th>
                      <th className="label-th p-3 text-left">Tow</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">CCE</th>
                      <th className="label-th hidden p-3 text-left lg:table-cell">Assigned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {rows.map((b) => {
                      // Only cases replicated from a detailing job have a panel
                      // to open; directly keyed-in cases stay flat rows.
                      const jobId = b.sourceDetailingJobId;
                      const isExpanded = expandedId === b.id;
                      const toggle = jobId ? () => setExpandedId(isExpanded ? null : b.id) : undefined;
                      return (
                        <Fragment key={b.id}>
                          <tr
                            className={`transition-colors ${toggle ? 'cursor-pointer' : ''} ${isHighlighted(b.vehicle?.vehicleNumber) ? highlightCls : glowClass(getFresh('breakdown', b.id))} ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                            onClick={toggle}
                            onKeyDown={toggle && activateOnKey(toggle)}
                            tabIndex={toggle ? 0 : undefined}
                            aria-expanded={toggle ? isExpanded : undefined}
                          >
                            <td className="px-3 py-2.5 font-semibold text-charcoal">
                              <span className="flex items-center gap-1.5">
                                {jobId && (
                                  <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                  </svg>
                                )}
                                {b.vehicle?.vehicleNumber || '—'}
                              </span>
                            </td>
                            <td className="hidden max-w-[160px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.vehicle?.model || ''}>{b.vehicle?.model || '—'}</td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${incidentTypeTone(b.incidentType)}`}>
                                {incidentTypeLabel(b.incidentType)}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                                {b.urgency || b.severity}
                              </span>
                            </td>
                            <td className="max-w-[160px] truncate px-3 py-2.5 text-neutral-600" title={b.customerName || ''}>{b.customerName || '—'}</td>
                            <td className="hidden px-3 py-2.5 font-mono text-neutral-600 lg:table-cell">{b.customerPhone || '—'}</td>
                            <td className="hidden max-w-[160px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.location || ''}>{b.location || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-neutral-500">
                              {fmtTime(b.reportedAt)}
                              <span className="ml-1 text-neutral-400">({b.minutesSinceReport}m)</span>
                            </td>
                            <td className="max-w-[260px] truncate px-3 py-2.5 text-neutral-700" title={b.summary}>{b.summary}</td>
                            <td className="hidden max-w-[140px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.workshopName || ''}>{b.workshopName || '—'}</td>
                            <td className="px-3 py-2.5">
                              {b.towRequired ? (
                                <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Yes</span>
                              ) : '—'}
                              {b.towVendor && <span className="ml-1 text-neutral-500">{b.towVendor}</span>}
                            </td>
                            <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{b.assignedCce || b.vehicle?.cceOwner || '—'}</td>
                            <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{b.assignedToUser?.fullName || '—'}</td>
                          </tr>

                          {jobId && isExpanded && (
                            <ExpandedBreakdownJobRow
                              jobId={jobId}
                              handleSave={handleSave}
                              setSendTarget={setSendTarget}
                            />
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {sendTarget && (() => {
        const { job: sj, timeSlot: ts, scope, pairIndex, currentCcr } = sendTarget;
        return (
          <SendToRunnerModal
            jobId={sj.id}
            vehicleNumber={sj.vehicleNumber}
            defaultName={currentCcr || sj.pickUpBy || sj.jobPic}
            defaultPhone={sj.contactNumber}
            defaultTimeSlot={slotLabelOf(ts)}
            defaultAddress={sj.address}
            company={sj.company}
            jobScope={scope ?? sj.jobScope}
            onClose={() => setSendTarget(null)}
            onAssigned={(runnerName, runnerEmail) => {
              if (pairIndex == null) return;
              // Re-read from the live cache — the modal can sit open past a
              // background refetch, and writing back from the open-time
              // snapshot would drop interim edits.
              const live = queryClient.getQueryData<JobDetailResponse>(['detailing-job', sj.id]);
              const pairs = normalizeWorkshopScopes((live?.data.job ?? sj).workshopScopes).map((p) => ({ ...p }));
              const base = pairs[pairIndex];
              if (!base) return;
              // A fresh assignment resets the pair's live state; only the
              // failure history carries over.
              pairs[pairIndex] = {
                workshop: base.workshop,
                scope: base.scope,
                ...(base.seq ? { seq: base.seq } : {}),
                ccr: runnerName,
                ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
                ...(base.failures?.length ? { failures: base.failures } : {}),
                dispatchedAt: new Date().toISOString(),
              };
              const [assigned] = pairs.splice(pairIndex, 1);
              pairs.unshift(assigned);
              handleSave(sj.id, 'workshopScopes', JSON.stringify(pairs));
            }}
          />
        );
      })()}
    </div>
  );
}
