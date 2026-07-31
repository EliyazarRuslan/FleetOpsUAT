'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import CapacityBar from '@/components/command-center/CapacityBar';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  SLOT_CAPACITIES_KEY,
  restoreSlotCapacities,
  writeSlotCapacity,
} from '../_lib/useSlotCapacities';

const MIN_CAPACITY = 1;
const MAX_CAPACITY = 30;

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
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (max == null || !canManage) return <CapacityBar count={count} max={max} />;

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

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => { setDraft(max); setOpen((v) => !v); }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${slotLabel} holds ${max} jobs — click to change`}
        aria-label={`${slotLabel} capacity ${count} of ${max} — change capacity`}
        className="interactive flex items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-gb-gold)]/60"
      >
        <CapacityBar count={count} max={max} />
        <svg className="size-3.5 shrink-0 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
        </svg>
      </button>

      {open && (
        // Native <dialog> rendered NON-modally (`open`, not showModal()) so it
        // stays anchored under its trigger; Escape + outside-click +
        // focus-return are handled above.
        <dialog
          open
          aria-label={`${slotLabel} capacity`}
          className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-[var(--color-warm-border)] bg-white p-3 text-left text-charcoal shadow-xl animate-fade-in"
        >
          <p className="text-[11px] font-bold uppercase tracking-label text-neutral-500">Jobs per {slotLabel}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDraft((v) => Math.max(MIN_CAPACITY, v - 1))}
              disabled={draft <= MIN_CAPACITY}
              aria-label="Decrease capacity"
              className="interactive flex size-8 items-center justify-center rounded-lg border border-neutral-200 text-lg font-bold leading-none text-charcoal hover:border-charcoal disabled:opacity-40"
            >
              −
            </button>
            <span className="font-display text-2xl font-semibold tabular-nums" aria-live="polite">{draft}</span>
            <button
              type="button"
              onClick={() => setDraft((v) => Math.min(MAX_CAPACITY, v + 1))}
              disabled={draft >= MAX_CAPACITY}
              aria-label="Increase capacity"
              className="interactive flex size-8 items-center justify-center rounded-lg border border-neutral-200 text-lg font-bold leading-none text-charcoal hover:border-charcoal disabled:opacity-40"
            >
              +
            </button>
          </div>
          {draft < count && (
            <p className="mt-2 text-[11px] font-semibold text-[var(--color-danger)]">
              {count} jobs already booked — the lane will read over capacity.
            </p>
          )}
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="interactive rounded-lg px-2 py-1 text-xs font-semibold text-neutral-500 hover:text-charcoal"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="interactive rounded-lg bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-neutral-400">Allowed {MIN_CAPACITY}–{MAX_CAPACITY}. Applies to every day&apos;s board.</p>
        </dialog>
      )}
    </div>
  );
}
