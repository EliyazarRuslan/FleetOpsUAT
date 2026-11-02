'use client';

import { Fragment, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import WideTableScroller from '@/app/(dashboard)/command-center/_components/WideTableScroller';
import JobSendToRunnerModal from '@/app/(dashboard)/command-center/_components/JobSendToRunnerModal';
import { useJobDetailEdits } from '@/app/(dashboard)/command-center/_lib/useJobDetailEdits';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import { activateOnKey } from '@/lib/a11y';
import { fmtReportedAt, incidentTypeLabel, incidentTypeTone, urgencyTone, timeAgo } from '@/lib/breakdownTone';
import RecoveryCaseDetail from './RecoveryCaseDetail';
import type { BreakdownCase } from '../_lib/types';

interface RecoveryCasesTableProps {
  cases: BreakdownCase[];
  /** Resolve the case — the page owns the mutation and its confirm prompt. */
  onCloseCase: (c: BreakdownCase) => void;
  /** Case id whose close is in flight, so only that button spins. */
  closingCaseId: string | null;
}

/** Header cells in the desktop table — the detail row spans all of them. */
const CASE_COLUMNS = 12;

/** Lists whose rows move when an expanded source job is edited. */
const INVALIDATE_KEYS: QueryKey[] = [['breakdowns'], ['detailing']];

/** Close Case + Exchange Voucher, compact enough to sit in a row cell.
 *  Stops propagation so pressing either never toggles the row. */
function CaseActions({ breakdownCase: c, onCloseCase, closing }: {
  breakdownCase: BreakdownCase;
  onCloseCase: (c: BreakdownCase) => void;
  closing: boolean;
}) {
  return (
    // Not a control itself — it shields the buttons inside from the row's
    // expand toggle, which the keyboard reaches through those buttons anyway.
    <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Button
        size="compact"
        variant="outline"
        className="min-h-11 md:min-h-9"
        loading={closing}
        onClick={() => onCloseCase(c)}
        aria-label={`Close case for ${c.vehicle.vehicleNumber}`}
      >
        Close
      </Button>
      <a
        href={`/api/vouchers/${c.id}`}
        target="_blank"
        rel="noopener noreferrer"
        title="Exchange Voucher"
        aria-label={`Exchange voucher for ${c.vehicle.vehicleNumber}`}
        className="interactive inline-flex size-11 items-center justify-center rounded-md border border-neutral-200 text-neutral-600 hover:border-ink hover:text-ink md:size-9"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
        </svg>
      </a>
    </span>
  );
}

/** Chevron + plate + model, matching the board's expandable first cell. */
function VehicleCell({ breakdownCase: c, expanded }: { breakdownCase: BreakdownCase; expanded: boolean }) {
  return (
    <span className="flex items-start gap-1.5">
      <svg className={`mt-0.5 size-3 shrink-0 text-neutral-400 transition-transform ${expanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{c.vehicle.vehicleNumber}</span>
        {c.vehicle.model && <span className="block truncate text-xs font-normal text-neutral-500">{c.vehicle.model}</span>}
      </span>
    </span>
  );
}

/**
 * Open recovery cases as one flat jobs table — no slot grouping. A row expands
 * into the case detail, which carries the board's own job detail panel when
 * the case was replicated from a detailing job. Cards below md.
 */
export default function RecoveryCasesTable({ cases, onCloseCase, closingCaseId }: RecoveryCasesTableProps) {
  const queryClient = useQueryClient();
  // One case expanded at a time, same as the planner's panels.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);

  // Inline edits inside the expanded panel autosave through the same staged
  // buffer the planner uses; the optimistic write lands on the by-id query
  // that feeds the panel.
  const staging = useJobDetailEdits(INVALIDATE_KEYS);
  const handleSave = staging.stage;
  const refreshCases = () => queryClient.invalidateQueries({ queryKey: ['breakdowns'] });

  const detailFor = (c: BreakdownCase) => (
    <RecoveryCaseDetail
      breakdownCase={c}
      handleSave={handleSave}
      setSendTarget={setSendTarget}
      onCaseChanged={refreshCases}
    />
  );

  return (
    <>
      <SaveBar count={staging.count} saving={staging.saving} error={staging.error} onSave={staging.save} />
      {/* Mobile card view */}
      <div className="card divide-y divide-neutral-100 overflow-hidden md:hidden">
        {cases.map((c) => {
          const isExpanded = expandedId === c.id;
          const toggle = () => setExpandedId(isExpanded ? null : c.id);
          return (
            <div key={c.id} className={c.urgency === 'URGENT' ? 'bg-[var(--status-danger-bg)]/30' : ''}>
              <div className="px-4 py-3">
                {/* Only the summary block toggles — the actions sit outside it
                    so no control ends up nested inside the disclosure. */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={toggle}
                  onKeyDown={activateOnKey(toggle)}
                  className="interactive w-full cursor-pointer text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <VehicleCell breakdownCase={c} expanded={isExpanded} />
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${incidentTypeTone(c.incidentType)}`}>
                          {incidentTypeLabel(c.incidentType)}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(c.urgency, c.severity)}`}>
                          {c.urgency || c.severity}
                        </span>
                        {c.towRequired && (
                          <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-xs font-semibold text-white">TOW</span>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs text-neutral-700">{c.summary}</p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500" title={fmtReportedAt(c.reportedAt)}>{timeAgo(c.minutesSinceReport)}</span>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                  {c.customerName && <span>{c.customerName}</span>}
                  {c.customerPhone && <span className="font-mono">{c.customerPhone}</span>}
                  {c.location && <span className="truncate">{c.location}</span>}
                  {(c.assignedCce || c.vehicle.cceOwner) && <span>CCE: {c.assignedCce || c.vehicle.cceOwner}</span>}
                  <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closingCaseId === c.id} />
                </div>
              </div>
              {isExpanded && detailFor(c)}
            </div>
          );
        })}
      </div>

      {/* Desktop table (md+): one flat list of open cases, rows expandable */}
      {/* No `overflow-hidden` on the panel — it would trap the scroller's
          sticky proxy bar; the header row rounds its own outer corners. */}
      <WideTableScroller label="open recovery cases" className="card hidden md:block [--clip-radius:var(--radius-lg)] [--clip-radius-top:var(--radius-lg)]">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80 [&>th:first-child]:rounded-tl-[var(--radius-lg)] [&>th:last-child]:rounded-tr-[var(--radius-lg)]">
              <th className="label-th sticky left-0 z-10 bg-[var(--color-muted-bg)] p-3 text-left">Vehicle</th>
              <th className="label-th p-3 text-left">Category</th>
              <th className="label-th p-3 text-left">Urgency</th>
              <th className="label-th p-3 text-left">Customer</th>
              <th className="label-th hidden p-3 text-left lg:table-cell">Phone</th>
              <th className="label-th hidden p-3 text-left lg:table-cell">Location</th>
              <th className="label-th p-3 text-left">Reported</th>
              <th className="label-th p-3 text-left">Summary</th>
              <th className="label-th hidden p-3 text-left lg:table-cell">Workshop</th>
              <th className="label-th hidden p-3 text-left lg:table-cell">CCE</th>
              <th className="label-th hidden p-3 text-left lg:table-cell">SRT</th>
              <th className="label-th sticky right-0 z-10 bg-[var(--color-muted-bg)] p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {cases.map((c) => {
              const isExpanded = expandedId === c.id;
              const toggle = () => setExpandedId(isExpanded ? null : c.id);
              return (
                <Fragment key={c.id}>
                  <tr
                    className={`cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--status-warning-bg)]/40' : c.urgency === 'URGENT' ? 'bg-[var(--status-danger-bg)]/30 hover:bg-[var(--status-danger-bg)]/60' : 'hover:bg-neutral-50/50'}`}
                    onClick={toggle}
                    onKeyDown={(e) => { if (e.target === e.currentTarget) activateOnKey(toggle)(e); }}
                    tabIndex={0}
                    aria-expanded={isExpanded}
                  >
                    <td className="sticky left-0 z-10 bg-[var(--color-surface-raised)] px-3 py-2.5">
                      <VehicleCell breakdownCase={c} expanded={isExpanded} />
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${incidentTypeTone(c.incidentType)}`}>
                        {incidentTypeLabel(c.incidentType)}
                      </span>
                      {c.towRequired && (
                        <span className="ml-1 inline-block rounded-full bg-neutral-800 px-2 py-0.5 text-xs font-semibold text-white">TOW</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(c.urgency, c.severity)}`}>
                        {c.urgency || c.severity}
                      </span>
                      {c.urgency && c.urgency !== c.severity && (
                        <span className="mt-1 block text-2xs text-neutral-500">Severity: {c.severity.toLowerCase()}</span>
                      )}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2.5 text-neutral-600" title={c.customerName || ''}>{c.customerName || '—'}</td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-neutral-600 lg:table-cell">{c.customerPhone || '—'}</td>
                    <td className="hidden max-w-[160px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={c.location || ''}>{c.location || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-neutral-500">
                      {fmtReportedAt(c.reportedAt)}
                      <span className="mt-1 block text-xs font-medium text-ink">{timeAgo(c.minutesSinceReport)}</span>
                    </td>
                    <td className="max-w-[260px] truncate px-3 py-2.5 text-neutral-700" title={c.summary}>{c.summary}</td>
                    <td className="hidden max-w-[140px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={c.workshopName || ''}>{c.workshopName || '—'}</td>
                    <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{c.assignedCce || c.vehicle.cceOwner || '—'}</td>
                    <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">
                      <SrtPoolCell holderName={c.holderName} recoveryStatus={c.recoveryStatus} status={c.status} />
                    </td>
                    <td className="sticky right-0 z-10 whitespace-nowrap border-l border-[var(--color-warm-border)] bg-[var(--color-surface-raised)] px-3 py-2.5 text-right">
                      <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closingCaseId === c.id} />
                    </td>
                  </tr>

                  {isExpanded && (
                    // Shields the detail panel's own controls from the row toggle.
                    <tr onClick={(e) => e.stopPropagation()}>
                      <td colSpan={CASE_COLUMNS} className="p-0">
                        {detailFor(c)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </WideTableScroller>

      {sendTarget && (
        <JobSendToRunnerModal
          target={sendTarget}
          handleSave={handleSave}
          onClose={() => setSendTarget(null)}
        />
      )}
    </>
  );
}

/** Pool state cell: UNCLAIMED (amber) until an SRT accepts/is sent the case,
 *  then the holder's name with the field-lifecycle badge alongside. */
function SrtPoolCell({
  holderName,
  recoveryStatus,
  status,
}: {
  holderName: string | null;
  recoveryStatus: string | null;
  status: string;
}) {
  if (status === 'RESOLVED') {
    return <span className="text-neutral-400">{holderName ?? '—'}</span>;
  }
  if (!holderName) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-2xs font-semibold tracking-wide text-[var(--status-warning-fg)] uppercase">
        <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-amber-500" />
        Unclaimed
      </span>
    );
  }
  const lifecycle = (recoveryStatus ?? 'DISPATCHED').toUpperCase();
  const tone =
    lifecycle === 'RECOVERED'
      ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
      : lifecycle === 'ONSITE'
        ? 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]'
        : 'bg-neutral-100 text-neutral-500';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium text-neutral-700">{holderName}</span>
      <span className={`rounded px-1.5 py-0.5 text-3xs font-semibold uppercase ${tone}`}>
        {lifecycle === 'DISPATCHED' ? 'Dispatched' : lifecycle === 'ONSITE' ? 'On site' : 'Recovered'}
      </span>
    </span>
  );
}
