'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopoverDismiss } from '@/hooks/usePopoverDismiss';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import SlotBookedMeter from './slot-table/SlotBookedMeter';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  SLOT_CAPACITIES_KEY,
  restoreSlotCapacities,
  writeSlotCapacity,
} from '../_lib/useSlotCapacities';
import { CspDialog } from '@/components/security/Csp';

const MIN_CAPACITY = 1;
const MAX_CAPACITY = 30;
/** Popover box, in px — used to clamp it inside the viewport. */
const POPOVER_W = 224;
const VIEWPORT_MARGIN = 8;

interface SlotCapacityControlProps {
  slotKey: string;
  slotLabel: string;
  count: number;
  /** Effective capacity — absent for the uncapped lanes. */
  max?: number;
}

/**
 * The slot header's capacity readout. Traffic (and anyone else granted
 * detailing → Manage Slot Capacity) gets a stepper popover to retune the lane;
 * everyone else sees the plain bar. Untimed lanes have no capacity to set.
 */
export default function SlotCapacityControl({ slotKey, slotLabel, count, max }: SlotCapacityControlProps) {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('detailing');
  const canManage = canDo('manage-slots');

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(max ?? MIN_CAPACITY);
  const [saving, setSaving] = useState(false);
  // The slot header clips its children, so the popover is portaled to <body>
  // and positioned against the trigger's viewport rect instead of nesting.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const popRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe portal gate, set once on mount
  useEffect(() => { setMounted(true); }, []); // react-doctor-disable-line react-doctor/rendering-hydration-no-flicker react-doctor/no-initialize-state -- server renders no popover; the flag flips after hydration so createPortal only runs client-side

  // Escape closes from anywhere and returns focus; focus moves into the panel on open.
  usePopoverDismiss(open, { onClose: () => setOpen(false), triggerRef, panelRef: popRef });

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    // A scroll or resize moves the trigger out from under the popover.
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onClick);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onClick);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  if (max == null || !canManage) return <SlotBookedMeter count={count} max={max} />;

  const save = async () => {
    if (draft === max) { setOpen(false); return; }
    setSaving(true);
    const snapshot = writeSlotCapacity(queryClient, slotKey, draft);
    try {
      const res = await fetch('/api/detailing/slots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: slotKey, capacity: draft }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not update capacity');
      }
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!json.success) throw new Error(json.error || 'Could not update capacity');
      toast.success(`${slotLabel} capacity set to ${draft}`);
      queryClient.invalidateQueries({ queryKey: SLOT_CAPACITIES_KEY });
      setOpen(false);
    } catch (err) {
      restoreSlotCapacities(queryClient, snapshot);
      setDraft(max);
      toast.error(err instanceof Error ? err.message : 'Could not update capacity');
    } finally {
      setSaving(false);
    }
  };

  // Position is taken from the trigger on open (right-aligned, clamped inside
  // the viewport) so the panel renders — and takes focus — in the same pass.
  const toggle = () => {
    if (open) { setOpen(false); return; }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.right - POPOVER_W), window.innerWidth - POPOVER_W - VIEWPORT_MARGIN);
    setPos({ top: rect.bottom + 8, left });
    setDraft(max);
    setOpen(true);
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${slotLabel} holds ${max} jobs — click to change`}
        aria-label={`${slotLabel} capacity ${count} of ${max} — change capacity`}
        className="interactive flex items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/60"
      >
        <SlotBookedMeter count={count} max={max} />
        <svg className="size-3.5 shrink-0 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
        </svg>
      </button>

      {open && mounted && pos && createPortal(
        // Native <dialog> rendered NON-modally (`open`, not showModal()) so it
        // keeps the trigger's context; portaled to <body> with a clamped fixed
        // position because the slot header clips overflow. Escape/focus via
        // usePopoverDismiss; outside-click above.
        <CspDialog
          ref={popRef}
          open
          aria-label={`${slotLabel} capacity`}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: POPOVER_W }}
          // flat-allow: floating popover shell
          className="z-[70] m-0 rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-left text-ink shadow-xl animate-fade-in"
        >
          <p className="text-xs font-bold text-neutral-500">Jobs per {slotLabel}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDraft((v) => Math.max(MIN_CAPACITY, v - 1))}
              disabled={draft <= MIN_CAPACITY}
              aria-label="Decrease capacity"
              // flat-allow: stepper button
              className={cn('interactive flex size-8 items-center justify-center rounded-md border border-neutral-200 text-lg font-bold leading-none text-ink hover:border-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
            >
              −
            </button>
            <span className="text-2xl font-semibold tabular-nums" aria-live="polite">{draft}</span>
            <button
              type="button"
              onClick={() => setDraft((v) => Math.min(MAX_CAPACITY, v + 1))}
              disabled={draft >= MAX_CAPACITY}
              aria-label="Increase capacity"
              // flat-allow: stepper button
              className={cn('interactive flex size-8 items-center justify-center rounded-md border border-neutral-200 text-lg font-bold leading-none text-ink hover:border-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
            >
              +
            </button>
          </div>
          {draft < count && (
            <p className="mt-2 text-xs font-semibold text-[var(--status-danger-fg)]">
              {count} jobs already booked — the lane will read over capacity.
            </p>
          )}
          <p className="mt-2 text-xs text-neutral-500">Allowed {MIN_CAPACITY}–{MAX_CAPACITY}.</p>
          {/* Capacity is one number per lane, not per date — say so before Save. */}
          <p
            role="note"
            // flat-allow: one-line capacity note in a dialog, CC look unchanged
            className="mt-2 rounded-md bg-[var(--status-warning-bg)] px-2 py-1.5 text-xs font-semibold text-[var(--status-warning-fg)]"
          >
            Applies to every day — past, today and future boards all use this capacity.
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="interactive rounded-md px-2 py-1 text-xs font-semibold text-neutral-500 hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={`interactive rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] ${DISABLED_CONTROL}`}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </CspDialog>,
        document.body,
      )}
    </div>
  );
}
