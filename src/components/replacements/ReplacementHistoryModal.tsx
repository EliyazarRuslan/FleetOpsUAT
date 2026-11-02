'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Input from '@/components/ui/Input';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import { formatDate } from '@/lib/utils';
import { parseReplacementReason } from '@/lib/replacementReasons';

interface ReplacementEvent {
  poolId: string;
  poolVehicle: string | null;
  makeModel: string | null;
  poolStatus: string | null;
  /** Raw stored value — parsed for display via parseReplacementReason(). */
  reason: string | null;
  replacedVehicle: string | null;
  breakdownCaseId: string | null;
  source: string | null;
  releasedStatus: string | null;
  assignedAt: string | null;
  assignedBy: string | null;
  releasedAt: string | null;
  isActive: boolean;
  isLegacy: boolean;
}

interface ReplacementChain {
  sourceVehicle: string;
  sourceMakeModel: string | null;
  customer: string | null;
  replacements: ReplacementEvent[];
}

interface HistoryResponse {
  success: boolean;
  data: { chains: ReplacementChain[]; totalReplacements: number };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Pre-fill the search — e.g. a job's vehicle number so the modal opens
   *  straight onto that vehicle's replacement chain. */
  initialQuery?: string;
}

function useDebounced(value: string, delay = 350): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(h);
  }, [value, delay]);
  return debounced;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return `${formatDate(iso)} · ${d.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' })}`;
}

function durationDays(startIso: string | null, endIso: string | null): string {
  if (!startIso) return '';
  const start = new Date(startIso);
  const end = endIso ? new Date(endIso) : new Date();
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return '';
  const days = Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
  return `${days}d`;
}

function ChainCard({ chain }: { chain: ReplacementChain }) {
  const total = chain.replacements.length;
  return (
    <div className="rounded-xl border border-neutral-200 bg-surface-raised overflow-hidden">
      {/* Source header */}
      <div className="bg-neutral-50 border-b border-neutral-200 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="label-section text-neutral-400">Original Vehicle</span>
          <span className="font-bold text-sm text-ink">{chain.sourceVehicle}</span>
          {chain.sourceMakeModel && (
            <span className="text-xs text-neutral-500 truncate">· {chain.sourceMakeModel}</span>
          )}
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] px-2.5 py-0.5 text-xs font-semibold">
            {total} replacement{total === 1 ? '' : 's'}
          </span>
        </div>
        {chain.customer && (
          <p className="mt-1 text-xs text-neutral-600">
            <span className="text-neutral-400">Customer:</span> {chain.customer}
          </p>
        )}
      </div>

      {/* Timeline */}
      <ol className="relative divide-y divide-neutral-100">
        {chain.replacements.map((ev, idx) => {
          // Rows predating the reason vocabulary render '—' rather than blank.
          const reason = parseReplacementReason(ev.reason);
          return (
          <li key={`${ev.poolId}-${ev.assignedAt ?? idx}`} className="px-4 py-3 relative">
            <div className="flex items-start gap-3">
              {/* Step dot */}
              <div className="flex flex-col items-center shrink-0 pt-1">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                    ev.isActive
                      ? 'bg-emerald-500 text-white'
                      : 'bg-neutral-200 text-neutral-600'
                  }`}
                  title={ev.isActive ? 'Currently active' : 'Released'}
                >
                  {idx + 1}
                </span>
              </div>

              {/* Event content */}
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-sm text-ink">{ev.poolVehicle ?? '—'}</span>
                  {ev.makeModel && (
                    <span className="text-xs text-neutral-500 truncate">· {ev.makeModel}</span>
                  )}
                  {ev.isActive && (
                    <span className="inline-block rounded-full bg-[var(--status-success-bg)] text-[var(--status-success-fg)] px-2 py-0.5 text-2xs font-semibold">
                      Active
                    </span>
                  )}
                  {ev.isLegacy && (
                    <span
                      className="inline-block rounded-full bg-neutral-100 text-neutral-600 px-2 py-0.5 text-2xs font-semibold"
                      title="Pre-audit record — timestamp derived from Date Out"
                    >
                      Legacy
                    </span>
                  )}
                </div>

                {ev.replacedVehicle && (
                  <p className="mt-1 text-xs text-[var(--status-warning-fg)]">
                    Took over from <span className="font-semibold">{ev.replacedVehicle}</span>
                    {reason.code || reason.note ? ` · ${reason.label}` : ''}
                  </p>
                )}

                <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <div className="flex gap-1.5 min-w-0">
                    <dt className="text-neutral-400 shrink-0">Assigned:</dt>
                    <dd className="text-neutral-700 truncate">{formatDateTime(ev.assignedAt)}</dd>
                  </div>
                  <div className="flex gap-1.5 min-w-0">
                    <dt className="text-neutral-400 shrink-0">
                      {ev.isActive ? 'Duration:' : 'Released:'}
                    </dt>
                    <dd className="text-neutral-700 truncate">
                      {ev.isActive
                        ? durationDays(ev.assignedAt, null)
                        : formatDateTime(ev.releasedAt)}
                      {!ev.isActive && ev.assignedAt && ev.releasedAt && (
                        <span className="text-neutral-400 ml-1">
                          ({durationDays(ev.assignedAt, ev.releasedAt)})
                        </span>
                      )}
                      {!ev.isActive && ev.releasedStatus && (
                        <span className="text-neutral-400 ml-1">→ {ev.releasedStatus}</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1.5 min-w-0">
                    <dt className="text-neutral-400 shrink-0">By:</dt>
                    <dd className="text-neutral-700 truncate">
                      {ev.assignedBy ?? (
                        <span
                          className="text-neutral-400 italic"
                          title="Recorded before the audit trail — no user captured"
                        >
                          Unknown
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1.5 min-w-0">
                    <dt className="text-neutral-400 shrink-0">Reason:</dt>
                    <dd className={`truncate ${reason.label === '—' ? 'text-neutral-400' : 'text-neutral-700'}`} title={reason.label}>
                      {reason.label}
                    </dd>
                  </div>
                  {ev.breakdownCaseId && (
                    <div className="flex gap-1.5 min-w-0">
                      <dt className="text-neutral-400 shrink-0">Case:</dt>
                      <dd className="text-neutral-700 truncate" title={ev.breakdownCaseId}>{ev.breakdownCaseId}</dd>
                    </div>
                  )}
                  {ev.poolStatus && (
                    <div className="flex gap-1.5 min-w-0">
                      <dt className="text-neutral-400 shrink-0">Status:</dt>
                      <dd className="text-neutral-700 truncate">{ev.poolStatus}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function ReplacementHistoryModal({ isOpen, onClose, initialQuery }: Props) {
  const [query, setQuery] = useState(initialQuery ?? ''); // react-doctor-disable-line react-doctor/no-derived-useState -- seed only; callers that pass initialQuery mount the modal fresh per open
  const debouncedQuery = useDebounced(query, 350);

  const { data, isLoading, isError } = useQuery<HistoryResponse>({
    queryKey: ['replacement-history', debouncedQuery],
    enabled: isOpen && debouncedQuery.trim().length >= 2,
    queryFn: async () => {
      const res = await fetch(
        `/api/fleet/replacements/history?q=${encodeURIComponent(debouncedQuery.trim())}`,
      );
      if (!res.ok) throw new Error('Failed to load history');
      return res.json();
    },
  });

  const chains = data?.data.chains ?? [];
  const total = data?.data.totalReplacements ?? 0;
  const hasQuery = debouncedQuery.trim().length >= 2;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="xl"
      ariaLabel="Replacement History"
      header={
        <div>
          <p className="label-section text-neutral-400">Replacement Pool</p>
          <h2 className="text-lg font-semibold text-ink">Replacement History</h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Track the full chain of replacement vehicles assigned to a customer
          </p>
        </div>
      }
    >
      <div className="px-6 py-4 space-y-4">
        {/* Search */}
        <div>
          <label htmlFor="replacement-history-search" className="label-section text-neutral-400">Search by customer or vehicle</label>
          <Input
            id="replacement-history-search"
            type="text"
            placeholder="e.g. STARHUB LTD. or GBK7883R"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="mt-1"
          />
          <p className="text-xs text-neutral-400 mt-1.5">
            Minimum 2 characters. Partial match on customer name or vehicle number.
          </p>
        </div>

        {/* Summary */}
        {hasQuery && !isLoading && !isError && chains.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] px-4 py-3">
            <div>
              <p className="label-section text-[var(--status-warning-fg)]">Vehicles tracked</p>
              <p className="text-lg font-bold text-[var(--status-warning-fg)]">{chains.length}</p>
            </div>
            <div className="h-8 w-px bg-[var(--status-warning-border)]" />
            <div>
              <p className="label-section text-[var(--status-warning-fg)]">Total replacements</p>
              <p className="text-lg font-bold text-[var(--status-warning-fg)]">{total}</p>
            </div>
          </div>
        )}

        {/* Body */}
        {!hasQuery ? (
          <EmptyState
            title="Search to view history"
            description="Type a customer name or vehicle number to see the replacement chain."
          />
        ) : isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner />
          </div>
        ) : isError ? (
          <EmptyState
            tone="error"
            title="Couldn't load history"
            description="The history service returned an error. Try again in a moment."
          />
        ) : chains.length === 0 ? (
          <EmptyState
            title="No replacement history found"
            description="This customer or vehicle has no recorded replacement assignments."
          />
        ) : (
          <div className="space-y-4">
            {chains.map((c) => (
              <ChainCard key={c.sourceVehicle} chain={c} />
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
