'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/spinner';
import Tabs from '@/components/ui/tabs';
import {
  REASON_NOTE_MAX,
  REPLACEMENT_REASON_CODES,
  REPLACEMENT_REASON_LABELS,
  type ReplacementReasonCode,
} from '@/lib/replacementReasons';
import { RELEASED_STATUS_OPTIONS, SOURCE_TABS, type Candidate, type ChainInfo, type SourceTab } from './types';

const REASON_OPTIONS = REPLACEMENT_REASON_CODES.map((code) => ({ value: code, label: REPLACEMENT_REASON_LABELS[code] }));

/** Takeover banner + released-status control shown when the target already has an active cover. */
export function SwapBanner({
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
          <div className="mt-2 flex items-center gap-1.5 text-xs text-[var(--status-warning-fg)]">
            <span>{chain.activeCover} goes to</span>
            <Select
              aria-label={`${chain.activeCover} goes to`}
              selectSize="compact"
              value={releasedStatus}
              onChange={(e) => onReleasedStatus(e.target.value)}
              options={RELEASED_STATUS_OPTIONS}
            />
          </div>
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
export function ReasonPicker({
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
        <span aria-hidden className="text-xs font-bold text-neutral-500">
          Reason for replacement
        </span>
        <Select
          id="assign-reason-code"
          aria-label="Reason for replacement"
          selectSize="compact"
          value={reasonCode}
          onChange={(e) => onReasonCode(e.target.value as ReplacementReasonCode)}
          options={REASON_OPTIONS}
        />
        {breakdownCaseId && (
          <span className="rounded-sm bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">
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
            // flat-allow: text input
            className={`h-8 w-full rounded-md border bg-surface-raised px-2.5 text-xs focus:outline-none focus-visible:ring-2 ${
              noteMissing
                ? 'border-[var(--color-danger)] focus-visible:ring-[var(--color-danger)]/40'
                : 'border-neutral-200 focus-visible:ring-[var(--color-primary)]/40'
            }`}
          />
          {noteMissing && (
            <p className="mt-1 text-xs font-semibold text-[var(--status-danger-fg)]">
              Describe the reason before assigning.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function SourceTabBar({
  tab,
  onTab,
  counts,
}: {
  tab: SourceTab;
  onTab: (t: SourceTab) => void;
  counts: Record<SourceTab, number>;
}) {
  const items = SOURCE_TABS.map((t) => ({ id: t.key, label: t.label, count: counts[t.key] }));
  return (
    <div className="border-b border-neutral-200 bg-surface-raised px-5 py-2">
      <Tabs items={items} value={tab} onChange={onTab} ariaLabel="Replacement source" />
    </div>
  );
}

export function CandidateList({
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
                className={`rounded-sm px-2 py-0.5 text-xs font-semibold ${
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
            className={`interactive shrink-0 inline-flex items-center gap-1 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 ${DISABLED_CONTROL}`}
          >
            {assigning ? 'Assigning…' : 'Assign'}
          </button>
        </li>
      ))}
    </ul>
  );
}

