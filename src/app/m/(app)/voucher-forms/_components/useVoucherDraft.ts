'use client';

import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { MobileApiError } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { idbStorage } from '@/lib/offline/idbStorage';
import { listQueued, type QueuedItem } from '@/lib/offline/queue';
import type { SectionLocks } from '@/lib/vehicleVouchers/sectionLocks';
import { normalizeVoucherFormData } from '@/lib/vehicleVouchers/normalize';
import { DROPPED_SECTIONS_NOTICE, draftPayload, splitSaveResponse, withLockedValues } from './voucherDraftLocks';
import { fillableStage, stageFillFor, stampedEdit, type StageFillContext } from './stageAutofill';
import type {
  VehicleVoucherForm,
  VoucherFieldValue,
  VoucherFormData,
} from '@/lib/vehicleVouchers/types';

/** Debounce window between the last keystroke and the autosave PATCH. */
const AUTOSAVE_DELAY_MS = 800;

/** Local mirror key — shared by the write in `save()` and the read in the seed effect below. */
function voucherMirrorKey(voucherId: string): string {
  return ownerScopedKey(`voucher-draft:${voucherId}`);
}

function draftQueueId(voucherId: string): string {
  return ownerScopedKey(`voucher:${voucherId}:draft`);
}

/** Query key for the voucher record itself — kept in step with `detail/page.tsx`'s `useQuery`. */
function voucherQueryKey(voucherId: string): readonly [string, string] {
  return ['mobile-voucher-form', voucherId] as const;
}

/**
 * Identity of "what the editor is currently seeded from" — the voucher id
 * PLUS its `updatedAt`/`status`, not the id alone. A refetch after a live
 * 409 (or any other server-side change) brings back the SAME id but a new
 * `updatedAt`/`status`; without those in the key the editor would never
 * resync (`locked` would stay true and stale rejected edits would keep
 * showing instead of the server's actual record).
 */
function seedKey(form: VehicleVoucherForm): string {
  return `${form.id}:${form.updatedAt ?? ''}:${form.status}`;
}

/** Fire-and-forget flush of a still-debounced edit, e.g. on unmount — does not touch React state. */
async function flushPendingSave(voucherId: string, formData: VoucherFormData, locks: SectionLocks | undefined): Promise<void> {
  await idbStorage.setItem(voucherMirrorKey(voucherId), JSON.stringify({ formData, savedAt: Date.now() }));
  await submitOrQueue<VehicleVoucherForm>({
    id: draftQueueId(voucherId),
    url: `/api/mobile/voucher-forms/${voucherId}`,
    method: 'PATCH',
    body: draftPayload(formData, locks),
    kind: 'voucher-draft',
    keepPosition: true,
  });
}

interface StoredDraft {
  formData: VoucherFormData;
  savedAt: number;
}

/** Tolerates a missing/corrupt/legacy entry — the server copy wins when this returns `null`. */
function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (parsed && typeof parsed === 'object' && parsed.formData && typeof parsed.savedAt === 'number') {
      return { formData: parsed.formData, savedAt: parsed.savedAt };
    }
  } catch {
    // ignore — malformed local mirror, fall through to the server copy
  }
  return null;
}

const rememberStage = (_: string | null, sectionKey: string | null): string | null => sectionKey;

export interface VoucherDraftState {
  /** Local edits, signed legs as the server holds them, old stored values in the current shape. */
  formData: VoucherFormData;
  /**
   * The local-mirror check for this voucher has settled (a newer offline copy
   * adopted or ruled out), or the CCR has already edited — automatic fills may
   * now write without stopping that copy from being adopted.
   */
  ready: boolean;
  /** The stage Open's answers were copied into on this visit, if any (it shows a note). */
  copiedInto: string | null;
  isDraft: boolean;
  saving: boolean;
  savedFlash: boolean;
  /** True once the last autosave was parked in the offline queue rather than confirmed by the server. */
  savedOffline: boolean;
  saveError: string;
  /** Non-blocking note, e.g. an autosave whose changes to a signed leg were dropped server-side. */
  saveNotice: string;
  dismissNotice: () => void;
  /** The voucher left DRAFT on the server while this device still had it open (signed/voided elsewhere). */
  locked: boolean;
  handleChange: (key: string, value: VoucherFieldValue) => void;
  /** Several fields in one edit (e.g. a section's "All OK") — one state update, one autosave. */
  handleChanges: (patch: Record<string, VoucherFieldValue>) => void;
  /**
   * Save what is still debounced (or in flight) now, and resolve once it is sent or parked in the
   * offline queue. For "save before sign". Never rejects — a failure shows as `saveError`.
   */
  flushNow: () => Promise<void>;
}

/**
 * Local edits for one voucher: seeded from the server copy, autosaved
 * through the offline queue (`submitOrQueue`) while the form is still a
 * DRAFT. Debounced — a checklist run is dozens of taps, and one PATCH per
 * tap would fight the CCR's connection.
 *
 * Every autosave also mirrors `{ formData, savedAt }` into `idbStorage`
 * under `voucher-draft:<id>` so the edits survive a reopen before the queued
 * PATCH has synced. The queue item id (`voucher:<id>:draft`) is stable, so
 * re-queuing an edit made moments later overwrites the prior one instead of
 * stacking (last write wins). A `sent` outcome also writes the server's
 * response straight into the React Query cache, so the cache's `updatedAt`
 * tracks local saves instead of only catching up on the next full refetch.
 *
 * On seed, a local mirror is only adopted over the server copy when ALL of:
 *  - it is newer than the server's `updatedAt` (falling back to `createdAt`
 *    for a voucher never patched before),
 *  - its queue item is still pending (not `failed` — a set-aside item is not
 *    "still queued"), and
 *  - the runner has not already typed something for THIS voucher while that
 *    check (two IndexedDB round-trips) was still in flight — `dirtyRef`
 *    guards against the async seed clobbering a live keystroke.
 *
 * Reseeding itself (deciding whether to overwrite `formData` from the server
 * copy at all) is guarded the same way at a coarser grain: a refetch of the
 * SAME voucher that is still DRAFT, landing while an edit is dirty/pending/
 * in flight (`hasPendingEdit`), does NOT reset `formData` — only a voucher
 * swap or the status leaving DRAFT forces a resync. Without this,
 * `staleTime`-driven window-focus revalidation (see `QueryProvider`) or the
 * page's explicit `refetch()` calls (after a signature/generate) could land
 * mid-edit and revert the screen to an older snapshot while a newer PATCH is
 * still in flight.
 *
 * The save opts into `submitOrQueue`'s `conflictOn409` — a live 409 resolves
 * `{ status: 'conflict' }` instead of throwing, meaning the voucher moved
 * off DRAFT server-side (signed or voided elsewhere): the stale local mirror
 * is dropped, the voucher query is invalidated so the read-only view picks
 * up the real record, and the editor locks — no further autosave is
 * attempted this session (including one already scheduled from before the
 * lock — see `lockedRef`). A QUEUED item that later replays into a 409 gets
 * the same `conflictOn409` treatment inside `flushQueue`/the worker (set
 * aside `failed`, not silently dropped) — see `queue.ts`.
 */
export function useVoucherDraft(
  form: VehicleVoucherForm | undefined,
  voucherId: string,
  stages?: StageFillContext,
): VoucherDraftState {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState<VoucherFormData>({});
  // Which loaded voucher record the local edits are seeded from — id PLUS
  // updatedAt/status (see `seedKey`), so a refetch that brings back the same
  // id with a changed status/updatedAt (e.g. after a 409 invalidation) reseeds
  // too, not just a route swap to a different voucher.
  const [seededFor, setSeededFor] = useState<string | null>(null);
  // Tracked separately from `seededFor` so a same-voucher refetch can be told
  // apart from an actual voucher swap — only the latter (or the status
  // leaving DRAFT) forces a `formData` reset while an edit is in progress.
  const [seededVoucherId, setSeededVoucherId] = useState<number | null>(null);
  // True from the first edit of the current voucher until a `sent` outcome
  // confirms it landed. Deliberately state (safe to read during render),
  // unlike `dirtyRef`/`pendingRef` below which exist for async closures that
  // need a live value a stale render snapshot could not give them.
  const [hasPendingEdit, setHasPendingEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  // Stable so the toast's auto-hide timer is not restarted on every render.
  const dismissNotice = useCallback(() => setSaveNotice(''), []);
  const [locked, setLocked] = useState(false);
  // Voucher whose first local-mirror check has finished (see `ready`).
  const [mirrorCheckedFor, setMirrorCheckedFor] = useState<string | null>(null);
  const [copiedInto, markCopied] = useReducer(rememberStage, null);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The most recent still-debounced edit, so it can be flushed if the
  // component unmounts (or the voucher changes) before the timer fires.
  const pendingRef = useRef<VoucherFormData | null>(null);
  // Set on the first edit made against the currently seeded voucher; reset
  // whenever the seed effect below actually re-evaluates (i.e. a genuine
  // resync happens — see the early return in that effect).
  const dirtyRef = useRef(false);
  // Mirrors `locked` for `save()` to read without a stale-closure risk: a
  // debounce timer scheduled before a lock closes over that render's `save`
  // (and therefore that render's `locked` const, frozen at `false` forever),
  // so `save()` cannot rely on the reactive `locked` value directly.
  const lockedRef = useRef(false);
  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);
  // Monotonic counter, incremented at the top of every `save()` call.
  // `pendingRef`/`saveTimer` alone are not enough to tell "am I the latest
  // save" on a slow link: save(b) can START (nulling both at ITS top)
  // before save(a) resolves, so by the time save(a)'s `sent` branch checks
  // them it would wrongly see "nothing newer outstanding" even though
  // save(b) is mid-flight. Each call captures its own generation locally
  // and compares against the ref, which only the LATEST call's `sent`
  // branch can still match.
  const saveGenerationRef = useRef(0);
  // The save currently on the wire, so `flushNow` can wait for it.
  const inFlightRef = useRef<Promise<void> | null>(null);

  // Seed local edits from the server copy on first load (render-phase sync —
  // no effect round-trip, so the first paint already shows the prefilled job
  // details). The effect below may still replace this with a newer local
  // mirror once it resolves, unless the runner has typed in the meantime.
  const currentSeedKey = form ? seedKey(form) : null;
  const sameVoucher = form ? seededVoucherId === form.id : false;
  const mustResync = form ? !sameVoucher || form.status !== 'DRAFT' : false;
  if (form && currentSeedKey !== null && seededFor !== currentSeedKey) {
    setSeededFor(currentSeedKey);
    setSeededVoucherId(form.id);
    if (mustResync || !hasPendingEdit) {
      setFormData(form.formData ?? {});
      setSavedOffline(false);
      setLocked(false);
      setHasPendingEdit(false);
    }
  }

  useEffect(() => {
    if (!form) return;
    // A same-voucher refetch that intentionally skipped the formData reset
    // above has nothing for this check to do — the current (unsaved,
    // authoritative) formData must not be second-guessed by a local-mirror
    // lookup either.
    if (!mustResync && hasPendingEdit) return;
    // Reset here (an effect), not in the render-phase seed above — refs
    // must not be written during render. No user interaction can land
    // between that render committing and this effect running, so the
    // timing is equivalent to resetting it right when the new voucher seeds.
    dirtyRef.current = false;
    let cancelled = false;
    const reference = form.updatedAt ?? form.createdAt;
    const referenceMs = new Date(reference).getTime();
    const adoptNewerMirror = async (): Promise<void> => {
      const stored = parseStoredDraft(await idbStorage.getItem(voucherMirrorKey(voucherId)));
      if (!stored || stored.savedAt <= referenceMs || dirtyRef.current) return;

      let queued: QueuedItem[];
      try {
        queued = await listQueued();
      } catch (err) {
        console.error(`[useVoucherDraft] failed to check the offline queue for voucher ${voucherId}:`, err);
        return;
      }
      // A set-aside (`failed`) item is not pending — it will never replay on
      // its own, so its mirror is not "still queued" either.
      const stillQueued = queued.some((item) => item.id === draftQueueId(voucherId) && !item.failed);
      if (cancelled || !stillQueued || dirtyRef.current) return;

      // Drop any timer left over from a pre-seed edit so that stale value
      // never gets PATCHed on top of the mirror being adopted now.
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
        pendingRef.current = null;
      }
      setFormData(stored.formData);
      setSavedOffline(true);
    };
    // Settled either way (adopted, ruled out, or the lookup failed and was
    // logged) — automatic fills may write from now on.
    void adoptNewerMirror()
      .catch((err: unknown) => {
        console.error(`[useVoucherDraft] failed to read the local copy of voucher ${voucherId}:`, err);
      })
      .finally(() => {
        if (!cancelled) setMirrorCheckedFor(voucherId);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSeedKey, voucherId]);

  // On unmount (or a voucher/route swap) a still-debounced edit would
  // otherwise be silently dropped — flush it. This never touches React
  // state (the component may already be gone), so it can't warn about
  // updating an unmounted component.
  useEffect(
    () => () => {
      if (!saveTimer.current) return;
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending === null) return;
      const cached = queryClient.getQueryData<VehicleVoucherForm>(voucherQueryKey(voucherId));
      void flushPendingSave(voucherId, pending, cached?.sectionLocks).catch((err: unknown) => {
        console.error(`[useVoucherDraft] failed to flush the pending autosave for voucher ${voucherId} on unmount:`, err);
      });
    },
    [voucherId, queryClient],
  );

  const isDraft = form?.status === 'DRAFT' && !locked;
  // Once the CCR has typed, a newer local copy can no longer be adopted, so
  // there is nothing left for an automatic fill to wait for.
  const ready = sameVoucher && (mirrorCheckedFor === voucherId || hasPendingEdit);
  // What the editor shows and the fills read: signed legs as stored, old values in the current shape.
  const view = normalizeVoucherFormData(withLockedValues(formData, form));

  // B + C (stageAutofill.ts): once each time a rental stage becomes the active
  // one (Open on a new voucher, Close once Open is signed) — only after any
  // newer offline copy was adopted, never on a signed leg — saved like a typed answer.
  const fillKey = fillableStage(stages, isDraft && ready);
  const fillActiveStage = useEffectEvent(() => {
    const fill = stageFillFor(stages, view);
    if (!fill) return;
    applyChanges(fill.values);
    if (fill.copied) markCopied(fill.sectionKey);
  });
  useEffect(() => {
    if (fillKey) fillActiveStage();
  }, [fillKey]);

  /** Signed legs as of the freshest cached record (a refetch after a sign updates it before React re-renders). */
  function currentLocks(): SectionLocks | undefined {
    return queryClient.getQueryData<VehicleVoucherForm>(voucherQueryKey(voucherId))?.sectionLocks ?? form?.sectionLocks;
  }

  /** One save, tracked so `flushNow` can wait for it. */
  function save(next: VoucherFormData): Promise<void> {
    const run = performSave(next);
    inFlightRef.current = run;
    void run.finally(() => {
      if (inFlightRef.current === run) inFlightRef.current = null;
    });
    return run;
  }

  async function performSave(next: VoucherFormData) {
    // A debounce timer scheduled before a lock (see `lockedRef` above) can
    // still fire after it — never let it PATCH a voucher we already know
    // left DRAFT.
    if (lockedRef.current) return;
    // The debounce fired — this edit is now on the normal (state-updating)
    // path, so the unmount flush must not also send it.
    saveTimer.current = null;
    pendingRef.current = null;
    // Captured locally: only the call that is STILL the most recent one by
    // the time its response comes back may write to the cache / clear
    // `hasPendingEdit` — see the ref's doc above for why `pendingRef`/
    // `saveTimer` alone cannot tell that on a slow link.
    const gen = ++saveGenerationRef.current;
    setSaving(true);
    setSaveError('');
    try {
      await idbStorage.setItem(voucherMirrorKey(voucherId), JSON.stringify({ formData: next, savedAt: Date.now() }));
      const outcome = await submitOrQueue<VehicleVoucherForm>({
        id: draftQueueId(voucherId),
        url: `/api/mobile/voucher-forms/${voucherId}`,
        method: 'PATCH',
        body: draftPayload(next, currentLocks()),
        kind: 'voucher-draft',
        // A live 409 resolves { status: 'conflict' } instead of throwing —
        // see the JSDoc above and queue.ts's QueuedItem.conflictOn409 doc.
        conflictOn409: true,
        // A later edit re-queues this item; it must stay ahead of any queued sign (see QueuedItem.keepPosition).
        keepPosition: true,
      });
      if (outcome.status === 'sent') {
        const saved = splitSaveResponse(outcome.data);
        if (saved.droppedSections.length > 0) setSaveNotice(DROPPED_SECTIONS_NOTICE);
        await idbStorage.removeItem(voucherMirrorKey(voucherId));
        // `pendingRef`/`saveTimer` are nulled at the top of `save()` and
        // re-armed by `handleChange` — if either is set again here, a NEWER
        // edit was typed while this save was in flight and is still
        // outstanding. `gen === saveGenerationRef.current` additionally
        // covers a slow-link race those two alone would miss: save(b) can
        // start (nulling both AT ITS OWN top) before save(a) resolves, so
        // save(a) landing after that would otherwise see "nothing newer
        // outstanding" even though save(b) is the one still in flight.
        // Any of these being true means writing this response into the
        // cache (or clearing `hasPendingEdit`) now would let the
        // render-phase reseed revert the screen to this stale snapshot
        // right before the newer edit's own save (which will do both
        // correctly) has a chance to land.
        const noNewerEditPending =
          gen === saveGenerationRef.current && pendingRef.current === null && saveTimer.current === null;
        if (noNewerEditPending) {
          // Keep the cache's `updatedAt` in step with what we just saved, so
          // `seedKey` doesn't drift stale and force a spurious reseed on the
          // next render (e.g. from a background window-focus revalidation).
          queryClient.setQueryData(voucherQueryKey(voucherId), saved.form);
          setHasPendingEdit(false);
          // A stale save(a) that resolved `queued` AFTER save(b) already
          // started can have left this true — a live confirmation for the
          // latest edit must clear it, or the footer/header would keep
          // showing "Saved on phone" after the save actually landed.
          setSavedOffline(false);
        }
        setSavedFlash(true);
      } else if (outcome.status === 'conflict') {
        // The voucher left DRAFT elsewhere (signed/voided) — the local
        // mirror is stale, the editor locks, and the cached record is
        // invalidated so the read-only view reflects what actually happened.
        setSaveError('This voucher changed elsewhere and is no longer editable.');
        setLocked(true);
        await idbStorage.removeItem(voucherMirrorKey(voucherId));
        void queryClient.invalidateQueries({ queryKey: voucherQueryKey(voucherId) });
      } else if (gen === saveGenerationRef.current) {
        // Same staleness concern as the `sent` branch above: a `queued`
        // response for a save that is no longer the latest one must not
        // flip the indicator on behalf of an edit that has since moved on.
        setSavedOffline(true);
      }
    } catch (err) {
      // `conflictOn409` means a live 409 never reaches here (see above) — any
      // other 4xx/5xx, or an unexpected non-API error, still surfaces plainly.
      setSaveError(err instanceof MobileApiError ? err.message : 'Could not save your changes.');
    } finally {
      setSaving(false);
    }
  }

  /** One edit (typed or filled): local state, then the debounced autosave. */
  function applyChanges(patch: Record<string, VoucherFieldValue>) {
    dirtyRef.current = true;
    const next = { ...formData, ...patch };
    setFormData(next);
    setHasPendingEdit(true);
    // Any edit invalidates the last save's status, whether it landed live or offline.
    setSavedFlash(false);
    setSavedOffline(false);
    if (!isDraft) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    pendingRef.current = next;
    saveTimer.current = setTimeout(() => void save(next), AUTOSAVE_DELAY_MS);
  }

  async function flushNow(): Promise<void> {
    try {
      const pending = pendingRef.current;
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      if (pending !== null) await save(pending);
      await inFlightRef.current;
    } catch (err) {
      console.error(`[useVoucherDraft] flush before sign failed for voucher ${voucherId}:`, err);
    }
  }

  /** The CCR's edit — on an exchange stage the first one also stamps its date and time (C). */
  function handleChanges(patch: Record<string, VoucherFieldValue>) {
    applyChanges(stampedEdit(stages, view, patch));
  }

  function handleChange(key: string, value: VoucherFieldValue) {
    handleChanges({ [key]: value });
  }

  return {
    formData: view, ready, copiedInto, isDraft, saving, savedFlash, savedOffline, saveError,
    saveNotice, dismissNotice, locked, handleChange, handleChanges, flushNow,
  };
}
