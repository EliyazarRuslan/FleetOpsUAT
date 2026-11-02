'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
  RETURN_VEHICLE_SCOPE,
  type WorkshopScopePair,
} from '../_lib/workshopScopes';
import { useJobTypes } from '../_lib/useJobTypes';
import { useWorkshops } from '../_lib/useWorkshops';
import ReasonDialog from './ReasonDialog';

export type { WorkshopScopePair };

/** Sensitive actions that require a reason + confirm before running. */
type PendingAction = { type: 'remove' | 'reassign' | 'fail'; index: number };

const PENDING_COPY: Record<PendingAction['type'], { title: string; message: string; confirmLabel: string; tone: 'danger' | 'primary' }> = {
  remove: { title: 'Cancel this job scope?', message: 'The workshop entry is removed from the job. This is recorded in the job history.', confirmLabel: 'Cancel job scope', tone: 'danger' },
  reassign: { title: 'Reassign to another CCR?', message: 'The current assignment is replaced — you pick the new CCR next. This is recorded in the job history.', confirmLabel: 'Reassign', tone: 'primary' },
  fail: { title: 'Mark this job as FAILED?', message: 'The CCR is released from the job and the failure is logged permanently in the job history.', confirmLabel: 'Mark FAILED', tone: 'danger' },
};

interface Props {
  jobId: string;
  /** Structured pairs from the API — or the serialized JSON string the
   *  optimistic cache holds right after a save. Both are accepted. */
  pairs: WorkshopScopePair[] | string | null | undefined;
  /** Legacy single-value fallbacks — seed the first row for old rows. */
  legacyWorkshop: string;
  legacyScope: string;
  onSave: (id: string, key: string, value: string) => void;
  /** When provided, each filled row gets an "Assign to CCR" button so the CCE
   *  can dispatch that workshop visit to a CCR/SRT. */
  onSendJob?: (pair: WorkshopScopePair, index: number) => void;
  /** When provided, each filled row gets a "Ready to Return" button — sends
   *  the collect-back leg for that workshop visit to a CCR/SRT. */
  onReadyToReturn?: (pair: WorkshopScopePair) => void;
  /** When set, the CCR assign button is disabled with this reason — e.g. the
   *  replacement Yes/No decision is still pending. */
  assignBlockedReason?: string | null;
  /** Label on the assign button — 'CCR' on the detailing board (default),
   *  'SRT' on the Recoveries tracker. Same handoff either way. */
  assignLabel?: string;
  /** `canEdit('workshopScopes')` on the `detailing` module — false locks the
   *  workshop/scope inputs and the add/remove row controls. */
  canEditScopes?: boolean;
  /** Which Settings → Job Types list feeds the scope suggestions —
   *  'RECOVERY' on Breakdown-lane jobs, 'DETAILING' (default) elsewhere. */
  scopeCategory?: 'DETAILING' | 'RECOVERY';
}

const MAX_PAIRS = 10;

/**
 * Paired Workshop + Job Scope editor: each row is one workshop visit with its
 * scope; + adds another pair, ✕ removes one. Serialized to the job's
 * workshop_scopes JSON on commit (the API mirrors the legacy single-value
 * columns for the table/exports).
 */
// react-doctor-disable-next-line react-doctor/no-giant-component -- one cohesive controlled row-list: every row action (commit/fail/reassign/RTR/accident) mutates the same rows state + pending dialog; splitting forces 10+ callback props through a row component with no independent state
export default function WorkshopScopeEditor({ jobId, pairs, legacyWorkshop, legacyScope, onSave, onSendJob, onReadyToReturn, assignBlockedReason, assignLabel = 'CCR', canEditScopes = true, scopeCategory = 'DETAILING' }: Props) {
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft seeded once from props; server state refreshes remount via key
  const [rows, setRows] = useState<WorkshopScopePair[]>(() => {
    const initial = normalizeWorkshopScopes(pairs);
    if (initial.length > 0) return initial;
    if (legacyWorkshop || legacyScope) return [{ workshop: legacyWorkshop, scope: legacyScope }];
    return [{ workshop: '', scope: '' }];
  });

  const [pending, setPending] = useState<PendingAction | null>(null);
  const workshopOptions = useWorkshops();
  const jobTypeOptions = useJobTypes(scopeCategory);
  // "Accident?" replicates the failure into Recoveries — a detailing action
  // regardless of which page hosts this editor.
  const canFailToAccident = useModulePermissions('detailing').canDo('failed-accident');

  /** Record a reasoned action in the job history — best-effort, never blocks. */
  const logAction = (action: 'SCOPE_REMOVED' | 'CCR_REASSIGNED' | 'MARKED_FAILED', reason: string, detail: string) => {
    void fetch('/api/detailing/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, action, reason, detail: detail.slice(0, 400) }),
    }).then((res) => {
      if (!res.ok) console.error('[WorkshopScopeEditor] action log failed:', res.status);
    }).catch((err) => console.error('[WorkshopScopeEditor] action log failed:', err));
  };

  const handleConfirm = (reason: string) => {
    if (!pending) return;
    const r = rows[pending.index];
    if (!r) { setPending(null); return; }
    const pairText = [r.workshop.trim(), r.scope.trim()].filter(Boolean).join(' · ');
    if (pending.type === 'remove') {
      logAction('SCOPE_REMOVED', reason, pairText);
      removeRow(pending.index);
    } else if (pending.type === 'fail') {
      logAction('MARKED_FAILED', reason, `${pairText}${r.ccr?.trim() ? ` (CCR: ${r.ccr.trim()})` : ''}`);
      toggleUnsuccessful(pending.index, reason);
    } else {
      logAction('CCR_REASSIGNED', reason, `${pairText} — from ${r.ccr?.trim() ?? '—'}`);
      onSendJob?.(r, pending.index);
    }
    setPending(null);
  };

  /** FAILED because of an ACCIDENT — mark the visit failed as usual, then
   *  replicate the job into Recoveries as an accident case (best-effort;
   *  the failure itself never rolls back if the replication errors). */
  const handleConfirmAccident = (reason: string) => {
    if (!pending || pending.type !== 'fail') return;
    const r = rows[pending.index];
    if (!r) { setPending(null); return; }
    const pairText = [r.workshop.trim(), r.scope.trim()].filter(Boolean).join(' · ');
    logAction('MARKED_FAILED', `[ACCIDENT] ${reason}`, `${pairText}${r.ccr?.trim() ? ` (CCR: ${r.ccr.trim()})` : ''}`);
    toggleUnsuccessful(pending.index, reason);
    void fetch('/api/detailing/failed-accident', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, reason, workshop: r.workshop, scope: r.scope }),
    }).then(async (res) => {
      if (!res.ok) {
        console.error('[WorkshopScopeEditor] accident replication failed:', res.status);
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) {
        console.error('[WorkshopScopeEditor] accident replication failed:', json.error);
      }
    }).catch((err) => console.error('[WorkshopScopeEditor] accident replication failed:', err));
    setPending(null);
  };

  const commit = (next: WorkshopScopePair[]) => {
    // Single pass: drop empty rows, strip empty/false optional keys. The
    // per-visit stamps (startedAt/dispatchedAt/completedAt/photos) are
    // mobile/assign-written — always carried through so a text edit never
    // wipes them.
    const clean = next.flatMap((r) => {
      if (!r.workshop.trim() && !r.scope.trim()) return [];
      const out: WorkshopScopePair = { workshop: r.workshop, scope: r.scope };
      // Visit number — pair identity, not state. Dropping it would let the
      // server renumber the pair from its (re-orderable) array position.
      if (r.seq) out.seq = r.seq;
      if (r.ccr?.trim()) out.ccr = r.ccr;
      if (r.ccrEmail?.trim()) out.ccrEmail = r.ccrEmail;
      if (r.unsuccessful) out.unsuccessful = true;
      if (r.completed) out.completed = true;
      if (r.failures?.length) out.failures = r.failures;
      if (r.startedAt) out.startedAt = r.startedAt;
      if (r.startedBy) out.startedBy = r.startedBy;
      if (r.dispatchedAt) out.dispatchedAt = r.dispatchedAt;
      if (r.collectedAt) out.collectedAt = r.collectedAt;
      if (r.collectedBy) out.collectedBy = r.collectedBy;
      if (r.deliveredAt) out.deliveredAt = r.deliveredAt;
      if (r.deliveredBy) out.deliveredBy = r.deliveredBy;
      if (r.completedAt) out.completedAt = r.completedAt;
      if (r.returnedAt) out.returnedAt = r.returnedAt;
      if (r.returnedBy) out.returnedBy = r.returnedBy;
      if (r.replacementKeptAt) out.replacementKeptAt = r.replacementKeptAt;
      if (r.replacementKeptBy) out.replacementKeptBy = r.replacementKeptBy;
      if (r.photos?.length) out.photos = r.photos;
      if (r.photosAt && Object.keys(r.photosAt).length) out.photosAt = r.photosAt;
      return [out];
    });
    onSave(jobId, 'workshopScopes', JSON.stringify(clean));
  };

  /** CCE/Traffic flag: CCR won't proceed with this visit — persists
   *  immediately. Ticking FAILED appends a permanent {ccr, at} entry to the
   *  append-only `failures` log and frees the live assignment so a new CCR can
   *  be assigned; unticking only clears the current-state flag — the failures
   *  log (the Failed History record) is left untouched. */
  const toggleUnsuccessful = (i: number, reason?: string) => {
    const next = rows.map((r, idx) => {
      if (idx !== i) return r;
      // Visit stamps + photos survive both tick and untick — commit() strips
      // empty keys, so carrying them here keeps the record intact.
      const stamps: Partial<WorkshopScopePair> = {
        ...(r.seq ? { seq: r.seq } : {}),
        ...(r.startedAt ? { startedAt: r.startedAt } : {}),
        ...(r.startedBy ? { startedBy: r.startedBy } : {}),
        ...(r.dispatchedAt ? { dispatchedAt: r.dispatchedAt } : {}),
        ...(r.collectedAt ? { collectedAt: r.collectedAt } : {}),
        ...(r.collectedBy ? { collectedBy: r.collectedBy } : {}),
        ...(r.deliveredAt ? { deliveredAt: r.deliveredAt } : {}),
        ...(r.deliveredBy ? { deliveredBy: r.deliveredBy } : {}),
        ...(r.completedAt ? { completedAt: r.completedAt } : {}),
        ...(r.returnedAt ? { returnedAt: r.returnedAt } : {}),
        ...(r.returnedBy ? { returnedBy: r.returnedBy } : {}),
        ...(r.replacementKeptAt ? { replacementKeptAt: r.replacementKeptAt } : {}),
        ...(r.replacementKeptBy ? { replacementKeptBy: r.replacementKeptBy } : {}),
        ...(r.photos?.length ? { photos: r.photos } : {}),
        ...(r.photosAt && Object.keys(r.photosAt).length ? { photosAt: r.photosAt } : {}),
      };
      if (r.unsuccessful) {
        // Untick — remove only the current-state flag; history stays. The live
        // assignment (ccr + its email identity) is preserved.
        const cleared: WorkshopScopePair = { workshop: r.workshop, scope: r.scope, ...stamps };
        if (r.ccr?.trim()) cleared.ccr = r.ccr;
        if (r.ccrEmail?.trim()) cleared.ccrEmail = r.ccrEmail;
        if (r.completed) cleared.completed = true;
        if (r.failures?.length) cleared.failures = r.failures;
        return cleared;
      }
      // Tick — append the failure record (with the required reason) and free
      // the live assignment.
      const entry = {
        ...(r.ccr?.trim() ? { ccr: r.ccr.trim() } : {}),
        ...(r.ccrEmail?.trim() ? { ccrEmail: r.ccrEmail.trim().toLowerCase() } : {}),
        at: new Date().toISOString(),
        ...(r.startedAt ? { startedAt: r.startedAt } : {}),
        ...(reason?.trim() ? { reason: reason.trim().slice(0, 400) } : {}),
      };
      const failed: WorkshopScopePair = {
        workshop: r.workshop,
        scope: r.scope,
        unsuccessful: true,
        failures: [...(r.failures ?? []), entry],
        ...stamps,
      };
      if (r.completed) failed.completed = true;
      return failed;
    });
    setRows(next);
    commit(next);
  };

  /** Clear the pair's CCR assignment — row falls back to the CCR button.
   *  Display-level only: an already-sent runner link stays active (revoke via
   *  the CCR/SRT Progress Cancel/Reassign buttons). */
  const clearCcr = (i: number) => {
    const next = rows.map((r, idx) => {
      if (idx !== i) return r;
      const cleared: WorkshopScopePair = { workshop: r.workshop, scope: r.scope };
      // The visit keeps its number across reassignment — only live state resets.
      if (r.seq) cleared.seq = r.seq;
      if (r.unsuccessful) cleared.unsuccessful = true;
      if (r.completed) cleared.completed = true;
      if (r.failures?.length) cleared.failures = r.failures;
      return cleared;
    });
    setRows(next);
    commit(next);
  };

  const update = (i: number, key: keyof WorkshopScopePair, value: string) => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  };

  const addRow = () => {
    if (rows.length >= MAX_PAIRS) return;
    setRows((prev) => [...prev, { workshop: '', scope: '' }]);
  };

  /** RTR click: auto-append the collect-back leg ("Returning of Vehicle",
   *  carrying the clicked row's workshop — the vehicle is collected from
   *  there; no CCR yet, the gold CCR button on the new row assigns one),
   *  then let the parent flip the job to READY_RETURN. Appended once per
   *  workshop — repeat RTR clicks don't stack return rows. */
  const handleReadyToReturn = (r: WorkshopScopePair) => {
    const workshop = r.workshop.trim();
    const hasReturnLeg = rows.some(
      (p) =>
        isReturnVehicleScope(p.scope) &&
        p.workshop.trim().toLowerCase() === workshop.toLowerCase(),
    );
    if (!hasReturnLeg && rows.length < MAX_PAIRS) {
      const next = [...rows, { workshop, scope: RETURN_VEHICLE_SCOPE }];
      setRows(next);
      commit(next);
    }
    onReadyToReturn?.(r);
  };

  const removeRow = (i: number) => {
    const next = rows.filter((_, idx) => idx !== i);
    const ensured = next.length > 0 ? next : [{ workshop: '', scope: '' }];
    setRows(ensured);
    commit(ensured);
  };

  return (
    <div className="space-y-1.5">
      {/* Suggestion lists — ids scoped by jobId so several editors can mount
          on one board without duplicate datalist ids. */}
      <datalist id={`ws-options-${jobId}`}>
        {workshopOptions.map((w) => <option key={w} value={w} />)}
      </datalist>
      <datalist id={`scope-options-${jobId}`}>
        {jobTypeOptions.map((t) => <option key={t} value={t} />)}
      </datalist>
      {rows.map((r, i) => (
        <div key={i} className={`flex items-start gap-1.5 ${r.unsuccessful ? '-mx-1.5 rounded-lg bg-[color-mix(in_srgb,var(--status-warning-bg)_70%,var(--color-surface-raised))] px-1.5 py-1' : r.completed ? '-mx-1.5 rounded-lg bg-[color-mix(in_srgb,var(--status-success-bg)_70%,var(--color-surface-raised))] px-1.5 py-1' : ''}`}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity; commit reads live state, not keys */}
          <input
            aria-label={`Workshop ${i + 1}`}
            placeholder="Workshop"
            list={`ws-options-${jobId}`}
            value={r.workshop}
            onChange={(e) => update(i, 'workshop', e.target.value)}
            onBlur={() => commit(rows)}
            disabled={!canEditScopes}
            title={canEditScopes ? r.workshop || undefined : 'Not permitted for your role'}
            className="h-8 min-w-36 flex-1 rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
          <input
            aria-label={`Job scope ${i + 1}`}
            placeholder="Job scope"
            list={`scope-options-${jobId}`}
            value={r.scope}
            onChange={(e) => update(i, 'scope', e.target.value)}
            onBlur={() => commit(rows)}
            disabled={!canEditScopes}
            title={canEditScopes ? undefined : 'Not permitted for your role'}
            className="h-8 min-w-0 flex-1 rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
          <button
            type="button"
            onClick={() => {
              // Blank drafts vanish silently; a filled scope needs a reason.
              if (!r.workshop.trim() && !r.scope.trim()) removeRow(i);
              else setPending({ type: 'remove', index: i });
            }}
            disabled={!canEditScopes}
            title={canEditScopes ? 'Remove this workshop entry' : 'Not permitted for your role'}
            aria-label={`Remove workshop entry ${i + 1}`}
            className="interactive mt-1 shrink-0 rounded p-1 text-neutral-400 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-neutral-400"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          {onSendJob && (r.workshop.trim() || r.scope.trim()) && (
            r.ccr?.trim() ? (
              // Assigned — pale-gold pill: ✕ clears the assignment, name
              // reassigns. A completed visit wears the success wash instead, so
              // the CCR chip reads done alongside its green row.
              <span
                className={`inline-flex h-8 w-28 shrink-0 items-stretch overflow-hidden rounded-md ${r.completed ? 'bg-[var(--status-success-bg)]' : 'bg-[var(--color-primary)]/20'}`}
              >
                <button
                  type="button"
                  onClick={() => clearCcr(i)}
                  title="Clear assignment — back to the CCR button (doesn't revoke a sent link)"
                  aria-label={`Clear CCR assignment for workshop entry ${i + 1}`}
                  className="interactive flex shrink-0 items-center px-1.5 text-ink/50 hover:bg-[var(--color-primary)]/30 hover:text-ink"
                >
                  <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setPending({ type: 'reassign', index: i })}
                  title={`Assigned to ${r.ccr.trim()} — click to reassign`}
                  aria-label={`Reassign workshop job ${i + 1} (currently ${r.ccr.trim()})`}
                  className="interactive min-w-0 flex-1 truncate px-1 text-3xs font-extrabold uppercase tracking-label text-ink hover:bg-[var(--color-primary)]/35"
                >
                  {r.ccr.trim()}
                </button>
              </span>
            ) : assignBlockedReason ? (
              <button
                type="button"
                disabled
                title={assignBlockedReason}
                aria-label={`Assign workshop job ${i + 1} to a ${assignLabel} — ${assignBlockedReason}`}
                className="inline-flex h-8 w-28 shrink-0 cursor-not-allowed items-center justify-center rounded-md bg-neutral-200 px-2.5 text-3xs font-extrabold uppercase tracking-label text-neutral-400"
              >
                {assignLabel}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSendJob(r, i)}
                title={`Assign this workshop job to a ${assignLabel}`}
                aria-label={`Assign workshop job ${i + 1} to a ${assignLabel}`}
                className="interactive inline-flex h-8 w-28 shrink-0 items-center justify-center rounded-md bg-[var(--color-primary)] px-2.5 text-3xs font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)]"
              >
                {assignLabel}
              </button>
            )
          )}
          {onReadyToReturn && (r.workshop.trim() || r.scope.trim()) && (
            <button
              type="button"
              onClick={() => handleReadyToReturn(r)}
              title="Ready to Return — vehicle ready, send the collect-back job to a CCR"
              aria-label={`Send ready-to-return for workshop entry ${i + 1} to a CCR`}
              className="interactive inline-flex h-8 shrink-0 items-center rounded-md bg-[var(--status-success-bg)] px-2.5 text-3xs font-extrabold uppercase tracking-label text-[var(--status-success-fg)] hover:bg-[color-mix(in_srgb,var(--status-success-bg)_80%,var(--status-success-fg))]"
            >
              RTR
            </button>
          )}
          {(r.workshop.trim() || r.scope.trim()) && (() => {
            // A job can only fail WITH a CCR on it — no assignee, nothing to
            // fail. Unticking an already-failed pair stays allowed (its ccr
            // was cleared by the fail itself).
            const canToggle = Boolean(r.unsuccessful || r.ccr?.trim());
            return (
              <label
                className={`flex h-8 shrink-0 select-none items-center gap-1 text-[9px] font-extrabold uppercase tracking-label ${canToggle ? 'cursor-pointer text-neutral-500' : 'cursor-not-allowed text-neutral-300'}`}
                title={canToggle ? "CCR won't proceed with this job — vehicle needs to be returned" : 'Assign a CCR first — a job without an assignee cannot fail'}
              >
                <input
                  type="checkbox"
                  checked={!!r.unsuccessful}
                  disabled={!canToggle}
                  onChange={() => {
                    // Ticking FAILED needs a reason + confirm; unticking is a
                    // plain flag clear (history already recorded).
                    if (r.unsuccessful) toggleUnsuccessful(i);
                    else setPending({ type: 'fail', index: i });
                  }}
                  aria-label={`Mark workshop entry ${i + 1} failed`}
                  className="size-3.5 accent-[var(--color-primary)] disabled:cursor-not-allowed"
                />
                Failed
              </label>
            );
          })()}
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        disabled={rows.length >= MAX_PAIRS || !canEditScopes}
        title={canEditScopes ? undefined : 'Not permitted for your role'}
        className="interactive inline-flex items-center gap-1 rounded-md border border-dashed border-neutral-300 px-2 py-1 text-xs font-semibold text-neutral-500 hover:border-ink hover:text-ink disabled:opacity-40"
      >
        <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
        Add workshop
      </button>

      {pending && (
        <ReasonDialog
          title={PENDING_COPY[pending.type].title}
          message={PENDING_COPY[pending.type].message}
          confirmLabel={PENDING_COPY[pending.type].confirmLabel}
          tone={PENDING_COPY[pending.type].tone}
          secondaryLabel={pending.type === 'fail' && canFailToAccident ? 'Accident?' : undefined}
          onSecondary={pending.type === 'fail' && canFailToAccident ? handleConfirmAccident : undefined}
          onConfirm={handleConfirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
