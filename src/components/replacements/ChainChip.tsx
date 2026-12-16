'use client';

import { FOCUS_RING_INSET } from '@/components/ui/controlStates';
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopoverDismiss } from '@/hooks/usePopoverDismiss';
import { chainChipLabel, type ChainHop, type ChainSummary } from '@/lib/replacementChain';
import { CspDialog } from '@/components/security/Csp';


/** Popover box, in px — used to clamp it inside the viewport. */
const POPOVER_W = 300;
const VIEWPORT_MARGIN = 8;

interface ChainChipProps {
  /** Root contract vehicle the chain belongs to. */
  root: string;
  /** Undefined / single-hop chains render nothing. */
  summary: ChainSummary | undefined;
}

const dayLabel = (days: number | null): string => (days == null ? '' : `${days}d`);

function HopReasons({ hops }: { hops: ChainHop[] }) {
  return (
    <dl className="mt-2.5 space-y-1.5 border-t border-[var(--color-warm-border)] pt-2.5">
      {hops.map((hop) => (
        <div key={hop.eventId} className="flex items-baseline gap-2 text-xs">
          <dt className="w-[72px] shrink-0 font-semibold tabular-nums text-ink">
            {hop.coveringVehicle}
          </dt>
          <dd className="min-w-0 flex-1 text-neutral-600">
            <span className="break-words">{hop.reasonLabel}</span>
            {hop.isActive ? (
              <span className="ml-1.5 font-semibold text-[var(--status-success-fg)]">· current</span>
            ) : (
              hop.days != null && <span className="ml-1.5 text-neutral-500">· {dayLabel(hop.days)}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * "3rd replacement" badge for a row whose vehicle has already burned through
 * more than one cover, with the full hop trail behind a click.
 *
 * Only renders from the second hop onwards — a first assignment is the normal
 * case and badging it would clutter every row. The popover is portaled to
 * <body> and clamped to the viewport because table cells clip overflow (same
 * approach as SlotCapacityControl).
 */
export default function ChainChip({ root, summary }: ChainChipProps) {
  const label = chainChipLabel(summary);

  const [open, setOpen] = useState(false);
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

  if (!label || !summary) return null;

  const { hops, hopCount, totalDaysCovered } = summary;

  // Position is taken from the chip on open (left-aligned, clamped inside the
  // viewport) so the panel renders in the same pass as `open`.
  const toggle = () => {
    if (open) { setOpen(false); return; }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), window.innerWidth - POPOVER_W - VIEWPORT_MARGIN);
    setPos({ top: rect.bottom + 6, left });
    setOpen(true);
  };

  return (
    <span className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => { e.stopPropagation(); toggle(); }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label} for ${root} — show cover history`}
        title={`${root} has been covered by ${hopCount} vehicles — click for the trail`}
        // flat-allow: chip — cover chain
        className={`interactive touch-hit inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--color-primary)]/45 bg-[var(--color-primary)]/12 px-1.5 py-0.5 text-xs font-semibold text-ink hover:bg-[var(--color-primary)]/25 ${FOCUS_RING_INSET}`}
      >
        <svg className="size-2.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
        </svg>
        {label}
      </button>

      {open && mounted && pos && createPortal(
        // Native <dialog> rendered NON-modally (`open`, not showModal()) so the
        // row keeps its context; portaled to <body> with a clamped fixed
        // position because table cells clip overflow. Escape/focus via
        // usePopoverDismiss; outside-click above.
        <CspDialog
          ref={popRef}
          open
          aria-label={`Cover history for ${root}`}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: POPOVER_W }}
          // flat-allow: popover — floating dialog shell
          className="z-[70] m-0 rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-left text-ink shadow-xl animate-fade-in"
        >
          <p className="text-xs font-semibold text-ink">
            Cover history
          </p>
          <p className="mt-0.5 text-xs text-neutral-500">
            {hopCount} vehicles · {totalDaysCovered}d off contract
          </p>

          {/* The trail: A → B (5d) → C (2d) → D (current). */}
          <p className="mt-2 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 text-xs leading-snug">
            <span className="font-bold text-ink">{root}</span>
            {hops.map((hop) => (
              <Fragment key={hop.eventId}>
                <span aria-hidden className="text-neutral-500">→</span>
                <span className={hop.isActive ? 'font-bold text-[var(--status-success-fg)]' : 'font-semibold text-neutral-600'}>
                  {hop.coveringVehicle}
                  <span className="ml-0.5 font-normal text-neutral-500">
                    ({hop.isActive ? 'current' : dayLabel(hop.days) || '—'})
                  </span>
                </span>
              </Fragment>
            ))}
          </p>

          <HopReasons hops={hops} />
        </CspDialog>,
        document.body,
      )}
    </span>
  );
}
