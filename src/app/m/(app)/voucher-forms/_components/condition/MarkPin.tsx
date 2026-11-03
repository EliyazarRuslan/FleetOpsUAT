'use client';

import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';
import { PIN_TONE_CLASS, type PinTone } from './markModel';
import { CspButton } from '@/components/security/Csp';

/** A press must travel this far before it becomes a drag — taps stay taps. */
export const DRAG_THRESHOLD_PX = 6;
/** Arrow-key nudge: 1% of the view per press. */
export const NUDGE_STEP = 0.01;

const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-NUDGE_STEP, 0],
  ArrowRight: [NUDGE_STEP, 0],
  ArrowUp: [0, -NUDGE_STEP],
  ArrowDown: [0, NUDGE_STEP],
};

interface MarkPinProps {
  id: string;
  number: number;
  tone: PinTone;
  /** Position inside the visible window, 0–1 fractions. */
  fx: number;
  fy: number;
  label: string;
  selected: boolean;
  needsPhoto: boolean;
  /** Pins that can be dragged / nudged (not read-only, not from the baseline). */
  movable: boolean;
  readOnly: boolean;
  toDiagram: (clientX: number, clientY: number) => { x: number; y: number };
  onSelect: (id: string) => void;
  onDrag: (id: string, x: number, y: number) => void;
  onDrop: (id: string, x: number, y: number) => void;
  onNudge: (id: string, dx: number, dy: number) => void;
}

/**
 * One numbered pin: 28 px face inside a 44 px hit target. Colour follows the
 * mark's state and is never the only cue — pre-existing carries a check,
 * repaired is hollow + struck, a Major without a photo carries a camera dot.
 */
export default function MarkPin(props: MarkPinProps) {
  const { id, number, tone, fx, fy, label, selected, needsPhoto, movable, readOnly } = props;
  const press = useRef<{ pid: number; sx: number; sy: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!movable || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    press.current = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, dragging: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p || p.pid !== e.pointerId) return;
    if (!p.dragging && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < DRAG_THRESHOLD_PX) return;
    p.dragging = true;
    const pt = props.toDiagram(e.clientX, e.clientY);
    props.onDrag(id, pt.x, pt.y);
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const p = press.current;
    press.current = null;
    if (!p?.dragging) return;
    suppressClick.current = true;
    const pt = props.toDiagram(e.clientX, e.clientY);
    props.onDrop(id, pt.x, pt.y);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = NUDGE[e.key];
    if (!step || !movable) return;
    e.preventDefault();
    e.stopPropagation();
    props.onNudge(id, step[0], step[1]);
  };

  return (
    <CspButton
      type="button"
      data-pin={id}
      data-tone={tone}
      aria-label={label}
      aria-pressed={selected}
      disabled={readOnly}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        press.current = null;
      }}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        e.stopPropagation();
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        props.onSelect(id);
      }}
      style={{ left: `${fx * 100}%`, top: `${fy * 100}%`, touchAction: 'none' }}
      className={cn(
        'group absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full',
        'focus-visible:outline-[3px] focus-visible:outline-offset-[-1px] focus-visible:outline-[var(--color-primary-accessible)] disabled:cursor-default',
        selected ? 'z-20' : 'z-10',
        movable && !readOnly && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <span
        className={cn(
          'relative flex size-7 items-center justify-center rounded-full border-2 font-mono text-mobile-label font-bold tabular-nums',
          'shadow-[var(--shadow-raised)] transition-transform duration-150 motion-reduce:transition-none',
          'group-active:scale-110',
          PIN_TONE_CLASS[tone],
          // Selected: charcoal ring on a gold gap — ≥3:1 against the white body, never colour alone (also scaled).
          selected && 'scale-110 ring-[3px] ring-charcoal ring-offset-2 ring-offset-[var(--color-primary)]',
        )}
      >
        {number}
        {tone === 'existing' && <PinBadge className="bg-[var(--color-neutral-600)]" path="M4.5 12.75l6 6 9-13.5" />}
        {needsPhoto && <PinBadge className="bg-[var(--color-charcoal)]" path="M3 8.25h3l1.5-2.25h9L18 8.25h3V19.5H3zM12 16.5a3 3 0 100-6 3 3 0 000 6z" />}
      </span>
    </CspButton>
  );
}

function PinBadge({ className, path }: { className: string; path: string }) {
  return (
    <span aria-hidden className={cn('absolute -right-1.5 -top-1.5 flex size-3.5 items-center justify-center rounded-full text-white ring-2 ring-white', className)}>
      <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}
