'use client';

import { Fragment, useState } from 'react';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import { activateOnKey } from '@/lib/a11y';
import { fmtReportedAt, incidentTypeLabel, incidentTypeTone, urgencyTone } from '@/lib/breakdownTone';
import Spinner from '@/components/ui/spinner';
import JobDetailPanel from './JobDetailPanel';
import JobSendToRunnerModal from './JobSendToRunnerModal';
import { useJobDetailEdits } from '../_lib/useJobDetailEdits';
import type { BreakdownRow, SendTarget } from '../_lib/types';

interface BreakdownJobsSectionProps {
  collapsed: boolean;
  onToggle: () => void;
  /** Vehicle number to flash — set when a global-search breakdown hit lands
   *  here (breakdown-lane jobs have no slot-table row to expand). */
  highlightVehicle?: string | null;
}

/** Header cells in the desktop table — the expanded row spans all of them. */
const BREAKDOWN_COLUMNS = 13;

/** Lists whose rows move when an expanded job is edited. */
const INVALIDATE_KEYS: QueryKey[] = [['breakdowns-open'], ['detailing']];

/**
 * Open-breakdowns panel rendered below the time-slot tables. Shares the
 * `breakdowns-open` query cache with the page-level KPI strip so both stay in
 * sync without an extra fetch. Rows replicated from a detailing job expand
 * into the same detail panel the slot tables use.
 */
export default function BreakdownJobsSection({ collapsed, onToggle, highlightVehicle }: BreakdownJobsSectionProps) {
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
  const handleSave = useJobDetailEdits(INVALIDATE_KEYS);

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
                              {fmtReportedAt(b.reportedAt)}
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
                            <tr>
                              <td colSpan={BREAKDOWN_COLUMNS} className="p-0" onClick={(e) => e.stopPropagation()}>
                                <JobDetailPanel
                                  jobId={jobId}
                                  handleSave={handleSave}
                                  setSendTarget={setSendTarget}
                                />
                              </td>
                            </tr>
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

      {sendTarget && (
        <JobSendToRunnerModal
          target={sendTarget}
          handleSave={handleSave}
          onClose={() => setSendTarget(null)}
        />
      )}
    </div>
  );
}
