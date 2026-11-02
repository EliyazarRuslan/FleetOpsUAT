'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import Spinner from '@/components/ui/spinner';
import {
  REASON_NOTE_MAX,
  REPLACEMENT_REASON_CODES,
  REPLACEMENT_REASON_LABELS,
  type ReplacementReasonCode,
} from '@/lib/replacementReasons';
import {
  SOURCE_TABS,
  TAB_HINTS,
  type AvailabilityResponse,
  type AvailabilityVehicle,
  type Candidate,
  type CoverMode,
  type PoolResponse,
  type PoolVehicle,
  type SourceTab,
} from './assign-replacement/types';
import {
  isAssignable,
  toAvailCandidate,
  toLoustCandidate,
  toLtCandidate,
  toPoolCandidate,
  useOnCoverCandidates,
} from './assign-replacement/candidates';
import ExtendCoverPanel from './assign-replacement/ExtendCoverPanel';

interface Props {
  sourceVehicleNumber: string;
  /** Exact detailing job the assign was launched from — pins the Command
   *  Center sync to that job (a vehicle can hold several open jobs). */
  detailingJobId?: string | null;
  /** Breakdown case this assign was launched from — stamped on the chain hop
   *  and defaults the reason to Breakdown. */
  breakdownCaseId?: string | null;
  /** Reason the surrounding screen already knows; the CCE can still change it. */
  defaultReason?: ReplacementReasonCode;
  onClose: () => void;
  /** Called with the assigned plate (plus model/location when known) after a
   *  successful assign (e.g. the SRT form / Create Job form fill their fields). */
  onAssigned?: (vehicle: string, details?: { makeModel: string | null; location: string | null }) => void;
}

interface ChainInfo {
  requested: string;
  root: string;
  activeCover: string | null;
}

function ModalHeader({ chain, sourceVehicleNumber }: { chain: ChainInfo | undefined; sourceVehicleNumber: string }) {
  return (
    <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
      <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
        Assign Replacement
      </p>
      <h2 id="assign-replacement-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
        for {chain && chain.root !== chain.requested ? chain.root : sourceVehicleNumber}
      </h2>
      {chain && chain.root !== chain.requested && (
        <p className="mt-0.5 text-xs text-neutral-300">
          {chain.requested} is a replacement itself — the new vehicle covers the contract vehicle {chain.root}.
        </p>
      )}
    </div>
  );
}

/** Takeover banner + released-status control shown when the target already has an active cover. */
function SwapBanner({
  chain,
  releasedStatus,
  onReleasedStatus,
}: {
  chain: ChainInfo;
  releasedStatus: string;
  onReleasedStatus: (v: string) => void;
}) {
  return (
    <div className="border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/70 px-5 py-3">
      <div className="flex items-start gap-2.5">
        <svg className="mt-0.5 size-4 shrink-0 text-[var(--status-warning-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
        </svg>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[var(--status-warning-fg)]">
            {chain.activeCover} currently covers {chain.root} — assigning a new vehicle releases it automatically.
          </p>
          <label className="mt-2 flex items-center gap-1.5 text-xs text-[var(--status-warning-fg)]">
            {chain.activeCover} goes to
            <select
              value={releasedStatus}
              onChange={(e) => onReleasedStatus(e.target.value)}
              className="h-7 rounded-md border border-[var(--status-warning-border)] bg-surface-raised px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
            >
              <option value="Workshop">Workshop</option>
              <option value="Available">Available</option>
              <option value="Pending QC">Pending QC</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

/**
 * Why this hop is happening. Captured on EVERY assignment, not just swaps —
 * the reason is what makes a chain readable months later. Free text is only
 * collected (and only stored) for Other.
 */
function ReasonPicker({
  reasonCode,
  onReasonCode,
  reasonNote,
  onReasonNote,
  noteMissing,
  breakdownCaseId,
}: {
  reasonCode: ReplacementReasonCode;
  onReasonCode: (v: ReplacementReasonCode) => void;
  reasonNote: string;
  onReasonNote: (v: string) => void;
  noteMissing: boolean;
  breakdownCaseId?: string | null;
}) {
  return (
    <div className="border-b border-neutral-200 bg-surface-raised px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor="assign-reason-code" className="text-2xs font-bold uppercase tracking-label text-neutral-500">
          Reason for replacement
        </label>
        <select
          id="assign-reason-code"
          value={reasonCode}
          onChange={(e) => onReasonCode(e.target.value as ReplacementReasonCode)}
          className="h-7 rounded-md border border-neutral-200 bg-surface-raised px-2 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
        >
          {REPLACEMENT_REASON_CODES.map((code) => (
            <option key={code} value={code}>{REPLACEMENT_REASON_LABELS[code]}</option>
          ))}
        </select>
        {breakdownCaseId && (
          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-2xs font-medium text-neutral-600">
            Linked to breakdown case
          </span>
        )}
      </div>
      {reasonCode === 'OTHER' && (
        <div className="mt-2">
          <label htmlFor="assign-reason-note" className="sr-only">Describe the reason</label>
          <input
            id="assign-reason-note"
            type="text"
            value={reasonNote}
            maxLength={REASON_NOTE_MAX}
            onChange={(e) => onReasonNote(e.target.value)}
            placeholder="Say why — e.g. aircon fault on the cover"
            aria-invalid={noteMissing}
            className={`h-8 w-full rounded-lg border bg-surface-raised px-2.5 text-xs focus:outline-none focus-visible:ring-2 ${
              noteMissing
                ? 'border-[var(--color-danger)] focus-visible:ring-[var(--color-danger)]/40'
                : 'border-neutral-200 focus-visible:ring-[var(--color-primary)]/40'
            }`}
          />
          {noteMissing && (
            <p className="mt-1 text-2xs font-semibold text-[var(--status-danger-fg)]">
              Describe the reason before assigning.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function SourceTabBar({
  tab,
  onTab,
  counts,
}: {
  tab: SourceTab;
  onTab: (t: SourceTab) => void;
  counts: Record<SourceTab, number>;
}) {
  return (
    <div role="tablist" aria-label="Replacement source" className="flex gap-1 overflow-x-auto border-b border-neutral-200 bg-surface-raised px-5 pt-2">
      {SOURCE_TABS.map((t) => {
        const count = counts[t.key];
        const active = tab === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onTab(t.key)}
            className={`interactive relative -mb-px shrink-0 whitespace-nowrap rounded-t-lg border px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 ${
              active
                ? 'border-neutral-200 border-b-white bg-surface-raised text-ink'
                : 'border-transparent text-neutral-500 hover:text-ink'
            }`}
          >
            {t.label}
            <span
              className={`ml-1.5 rounded-full px-1.5 py-0.5 text-3xs font-bold tabular-nums ${
                active ? 'bg-[var(--color-primary)]/15 text-ink' : 'bg-neutral-100 text-neutral-500'
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function CandidateList({
  rows,
  loading,
  error,
  assigning,
  blockedReason,
  onAssign,
}: {
  rows: Candidate[];
  loading: boolean;
  error: boolean;
  assigning: boolean;
  /** Non-null when the form is incomplete — disables Assign and explains why. */
  blockedReason: string | null;
  onAssign: (row: Candidate) => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12"><Spinner size="sm" /></div>
    );
  }
  if (error) {
    return <div className="px-5 py-8 text-center text-sm text-[var(--status-danger-fg)]">Failed to load vehicles</div>;
  }
  if (rows.length === 0) {
    return (
      <div className="px-5 py-8 text-center text-sm text-neutral-500">
        No available replacement vehicles match
      </div>
    );
  }
  return (
    <ul className="divide-y divide-neutral-100">
      {rows.map((v) => (
        <li key={v.key} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--status-warning-bg)]/40">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-ink text-sm">{v.vehicle || '—'}</span>
              {v.tag && (
                <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">{v.tag}</span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  v.badge === 'Available'
                    ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                    : 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]'
                }`}
              >
                {v.badge}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
              {v.makeModel && <span>{v.makeModel}</span>}
              {v.colour && <span>{v.colour}</span>}
              {v.location && <span>📍 {v.location}</span>}
              {v.ord && <span>ORD: {v.ord}</span>}
              {v.company && <span>🏢 {v.company}</span>}
              {v.contractEnd && <span>Contract end: {v.contractEnd}</span>}
              {v.coverLoad && v.coverLoad.roots.length > 0 && (
                <span className="font-semibold text-ink">
                  covers {v.coverLoad.roots.map((r) => r.rootVehicle).join(', ')}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAssign(v)}
            disabled={assigning || blockedReason != null}
            title={blockedReason ?? undefined}
            className="interactive shrink-0 inline-flex items-center gap-1 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
          >
            {assigning ? 'Assigning…' : 'Assign'}
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ── Data hooks — candidate registers, cover chain, assign mutations ────── */

// Stable empties so the on-cover merge does not re-run on every render.
const NO_POOL_ROWS: PoolVehicle[] = [];
const NO_AVAIL_ROWS: AvailabilityVehicle[] = [];

/** The candidate registers (pool, availability, LOUST, long term, on cover), mapped to rows, with per-tab loading/error. */
function useCandidateSources(): {
  rows: Record<SourceTab, Candidate[]>;
  loading: Record<SourceTab, boolean>;
  error: Record<SourceTab, boolean>;
} {
  const pool = useQuery<PoolResponse>({
    queryKey: ['replacements', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements`);
      if (!res.ok) throw new Error('Failed to load pool');
      return res.json();
    },
  });

  // Vehicle Availability register — only rows on an assignable status
  // (Available, or Interim cover that can be redeployed).
  const avail = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'available', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=available`);
      if (!res.ok) throw new Error('Failed to load availability');
      return res.json();
    },
  });

  // LOUST tab of the register — same assignable filter as Vehicle Availability.
  const loust = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'loust', 'assignable'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=loust`);
      if (!res.ok) throw new Error('Failed to load LOUST');
      return res.json();
    },
  });

  // Long Term register — whole tab (long-term vehicles are mostly on hire, so
  // there is no 'Available' status to filter on; the CCE judges suitability).
  const lt = useQuery<AvailabilityResponse>({
    queryKey: ['vehicle-availability', 'long-term'],
    queryFn: async () => {
      const res = await fetch(`/api/vehicle-availability?tab=long-term`);
      if (!res.ok) throw new Error('Failed to load long term register');
      return res.json();
    },
  });

  // Already on cover — so VEH12, out for Veh 1, can be picked for Veh 2 too.
  // Same two fetches as the pool / availability tabs, filtered the other way.
  // LOUST rows out on Replacement count as on cover too.
  const availAndLoust = useMemo(
    () => [...(avail.data?.data ?? NO_AVAIL_ROWS), ...(loust.data?.data ?? NO_AVAIL_ROWS)],
    [avail.data, loust.data],
  );
  const onCover = useOnCoverCandidates(pool.data?.data ?? NO_POOL_ROWS, availAndLoust);

  return {
    rows: {
      pool: (pool.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toPoolCandidate),
      availability: (avail.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toAvailCandidate),
      loust: (loust.data?.data ?? []).filter((v) => isAssignable(v.status)).map(toLoustCandidate),
      'long-term': (lt.data?.data ?? []).map(toLtCandidate),
      'on-cover': onCover,
    },
    loading: {
      pool: pool.isLoading,
      availability: avail.isLoading,
      loust: loust.isLoading,
      'long-term': lt.isLoading,
      'on-cover': pool.isLoading || avail.isLoading || loust.isLoading,
    },
    error: {
      pool: pool.isError,
      availability: avail.isError,
      loust: loust.isError,
      'long-term': lt.isError,
      'on-cover': pool.isError || avail.isError || loust.isError,
    },
  };
}

/**
 * Chain context: is the target already covered? (target may itself be a
 * covering vehicle — the API resolves the root). Drives the takeover banner
 * and the swap controls.
 */
function useCoverChain(sourceVehicleNumber: string): ChainInfo | undefined {
  const { data } = useQuery<{ success: boolean; data: ChainInfo }>({
    queryKey: ['replacement-cover', sourceVehicleNumber],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements/cover?vehicle=${encodeURIComponent(sourceVehicleNumber)}`);
      if (!res.ok) throw new Error('Failed to load cover');
      return res.json();
    },
    staleTime: 10_000,
  });
  return data?.data;
}

interface AssignRequest {
  sourceVehicleNumber: string;
  detailingJobId?: string | null;
  reasonPayload: Record<string, unknown>;
  isSwap: boolean;
  releasedStatus: string;
  onClose: () => void;
  onAssigned?: Props['onAssigned'];
}

interface AssignArgs {
  id: string | number;
  coverMode?: CoverMode;
}

/** Pool + availability assign mutations behind one `assign(row)` entry point. */
function useAssignReplacement({
  sourceVehicleNumber,
  detailingJobId,
  reasonPayload,
  isSwap,
  releasedStatus,
  onClose,
  onAssigned,
}: AssignRequest): { assign: (row: Candidate, coverMode?: CoverMode) => void; assigning: boolean } {
  const queryClient = useQueryClient();

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['replacements'] });
    queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
    queryClient.invalidateQueries({ queryKey: ['command-center'] });
    queryClient.invalidateQueries({ queryKey: ['detailing'] });
  };

  const postAssign = async (url: string, method: string, { id, coverMode }: AssignArgs) => {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        replacementFor: sourceVehicleNumber,
        ...(detailingJobId ? { detailingJobId } : {}),
        ...reasonPayload,
        ...(coverMode ? { coverMode } : {}),
        ...((isSwap || coverMode === 'swap') && { releasedStatus }),
      }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error((errJson as { error?: string }).error || 'Assign failed');
    }
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Assign failed');
    return json;
  };

  const onAssignSuccess = () => {
    invalidateAll();
    toast.success(`Assigned replacement to ${sourceVehicleNumber}`);
    onClose();
  };

  const assignPoolMutation = useMutation({
    mutationFn: (args: AssignArgs) => postAssign('/api/fleet/replacements', 'PATCH', args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      onAssignSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const assignAvailabilityMutation = useMutation({
    mutationFn: (args: AssignArgs) =>
      postAssign('/api/vehicle-availability/assign-replacement', 'POST', args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      onAssignSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const assign = (row: Candidate, coverMode?: CoverMode) => {
    const notify = () => {
      if (row.vehicle) onAssigned?.(row.vehicle, { makeModel: row.makeModel, location: row.location });
    };
    if (row.source === 'pool') {
      assignPoolMutation.mutate({ id: String(row.assignId), coverMode }, { onSuccess: notify });
    } else {
      assignAvailabilityMutation.mutate({ id: Number(row.assignId), coverMode }, { onSuccess: notify });
    }
  };

  return {
    assign,
    assigning: assignPoolMutation.isPending || assignAvailabilityMutation.isPending,
  };
}

export default function AssignReplacementModal({
  sourceVehicleNumber,
  detailingJobId,
  breakdownCaseId,
  defaultReason,
  onClose,
  onAssigned,
}: Props) {
  useLockBodyScroll();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<SourceTab>('pool');
  const overlayRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, overlayRef, { onEscape: onClose });

  const { rows: sourceRows, loading, error } = useCandidateSources();
  const chain = useCoverChain(sourceVehicleNumber);
  const isSwap = Boolean(chain?.activeCover);
  // A breakdown-case assign is a breakdown by definition; otherwise the caller's
  // hint wins, falling back to the commonest cause.
  const [reasonCode, setReasonCode] = useState<ReplacementReasonCode>(
    breakdownCaseId ? 'BREAKDOWN' : (defaultReason ?? 'BREAKDOWN'),
  );
  const [reasonNote, setReasonNote] = useState('');
  const [releasedStatus, setReleasedStatus] = useState('Workshop');
  // A candidate already on cover needs one more answer (also / move) before
  // the assign fires.
  const [pending, setPending] = useState<Candidate | null>(null);
  const [coverMode, setCoverMode] = useState<CoverMode>('extend');
  // Picking Other without saying why is the one thing the server rejects, so
  // block it here rather than round-tripping a 400.
  const noteMissing = reasonCode === 'OTHER' && reasonNote.trim().length === 0;

  const { assign, assigning } = useAssignReplacement({
    sourceVehicleNumber,
    detailingJobId,
    reasonPayload: {
      reasonCode,
      ...(reasonCode === 'OTHER' ? { reasonNote: reasonNote.trim() } : {}),
      ...(breakdownCaseId ? { breakdownCaseId } : {}),
    },
    isSwap,
    releasedStatus,
    onClose,
    onAssigned,
  });

  const onPick = (row: Candidate) => {
    if (row.coverLoad && row.coverLoad.roots.length > 0) setPending(row);
    else assign(row);
  };

  const activeRows = sourceRows[tab];
  const q = search.trim().toLowerCase();
  const rows = q
    ? activeRows.filter((v) =>
        [v.vehicle, v.makeModel, v.colour, v.tag, v.location, v.company]
          .some((f) => (f ?? '').toLowerCase().includes(q)),
      )
    : activeRows;

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={onClose}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires success/error toasts on assign that a top-layer native <dialog> would occlude; keeps the z-[60] custom-overlay stacking used elsewhere; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-replacement-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-2xl rounded-xl border border-neutral-200 bg-surface-raised shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <ModalHeader chain={chain} sourceVehicleNumber={sourceVehicleNumber} />

        {isSwap && chain && (
          <SwapBanner
            chain={chain}
            releasedStatus={releasedStatus}
            onReleasedStatus={setReleasedStatus}
          />
        )}

        <ReasonPicker
          reasonCode={reasonCode}
          onReasonCode={setReasonCode}
          reasonNote={reasonNote}
          onReasonNote={setReasonNote}
          noteMissing={noteMissing}
          breakdownCaseId={breakdownCaseId}
        />

        {pending ? (
          <ExtendCoverPanel
            candidate={pending}
            target={chain?.root ?? sourceVehicleNumber}
            coverMode={coverMode}
            onCoverMode={setCoverMode}
            releasedStatus={releasedStatus}
            onReleasedStatus={setReleasedStatus}
            onConfirm={() => assign(pending, coverMode)}
            onCancel={() => setPending(null)}
            busy={assigning}
          />
        ) : (
        <>
        <SourceTabBar
          tab={tab}
          onTab={setTab}
          counts={{
            pool: sourceRows.pool.length,
            availability: sourceRows.availability.length,
            loust: sourceRows.loust.length,
            'long-term': sourceRows['long-term'].length,
            'on-cover': sourceRows['on-cover'].length,
          }}
        />

        <div className="px-5 py-3 border-b border-neutral-200 bg-neutral-50">
          <input
            type="text"
            aria-label="Search replacement vehicles"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vehicle, model, colour, location, company..."
            className="h-8 w-full rounded-lg border border-neutral-200 bg-surface-raised px-3 text-xs focus:border-ink focus:outline-none"
          />
          <p className="mt-1.5 text-xs text-neutral-500">
            Showing {rows.length}{' '}
            {TAB_HINTS[tab]}
          </p>
        </div>

        <div className="max-h-[60vh] overflow-y-auto overscroll-contain">
          <CandidateList
            rows={rows}
            loading={loading[tab]}
            error={error[tab]}
            assigning={assigning}
            blockedReason={noteMissing ? 'Describe the reason before assigning' : null}
            onAssign={onPick}
          />
        </div>
        </>
        )}

        <div className="border-t border-neutral-200 bg-neutral-50 px-5 py-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="interactive rounded-md border border-neutral-200 bg-surface-raised px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
