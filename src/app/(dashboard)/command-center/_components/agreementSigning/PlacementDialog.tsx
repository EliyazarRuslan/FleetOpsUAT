'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import ModalFooter from '@/components/ui/ModalFooter';
import { FOCUS_RING } from '@/components/ui/controlStates';
import type { Box } from '@/lib/agreementSigning/box';
import { setBoxVars } from './boxVars';
import {
  clampDisplayBox, defaultDisplayBox, displaySize, dragBox, nudge, roundBox, toDisplay, toStored, type Handle,
} from './placementMath';
import type { Placement, SigningSummary } from './types';

export interface PlacementDialogProps {
  open: boolean;
  signing: SigningSummary;
  placement: Placement;
  busy?: boolean;
  onClose: () => void;
  /** Box in stored (unrotated) page points, one-based page. */
  onConfirm: (body: { signPage: number; box: Box }) => void;
  onCancelSigning: () => void;
}

type Drag = { handle: Handle; startX: number; startY: number; box: Box; pointerId: number };

const CORNERS: { handle: Exclude<Handle, 'move'>; className: string }[] = [
  { handle: 'nw', className: '-left-1.5 -top-1.5 cursor-nwse-resize' },
  { handle: 'ne', className: '-right-1.5 -top-1.5 cursor-nesw-resize' },
  { handle: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
  { handle: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
];

function initialPage(signing: SigningSummary, placement: Placement): number {
  const wanted = signing.signPage ?? placement.defaultSignPage;
  return Math.min(Math.max(1, wanted), placement.pages.length) - 1;
}

function initialBox(signing: SigningSummary, placement: Placement, index: number): Box {
  const page = placement.pages[index];
  if (signing.box && signing.signPage === index + 1) return clampDisplayBox(toDisplay(signing.box, page), page);
  return defaultDisplayBox(page);
}

/** Pixels per point for a loaded preview; 0 while it is loading, broken or not laid out. */
function measureScale(img: HTMLImageElement, pageWidth: number): number {
  if (!img.complete || img.naturalWidth === 0 || img.clientWidth === 0) return 0;
  return img.clientWidth / pageWidth;
}

/**
 * Staff confirm where the customer's signature goes: pick a page, drag or
 * resize the box (pointer or arrow keys), confirm. The box is kept in upright
 * page points and converted to stored space only when confirming.
 */
export default function PlacementDialog({
  open, signing, placement, busy = false, onClose, onConfirm, onCancelSigning,
}: PlacementDialogProps) {
  const [pageIndex, setPageIndex] = useState(() => initialPage(signing, placement));
  const [box, setBox] = useState<Box>(() => initialBox(signing, placement, initialPage(signing, placement)));
  const [scale, setScale] = useState(0);
  const [broken, setBroken] = useState<number | null>(null);
  // Callback refs: the Dialog mounts its portal a render later, so plain refs would be
  // empty when the effects first run and the observer would never attach.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const page = placement.pages[pageIndex];
  const size = displaySize(page);
  const ready = scale > 0 && broken !== pageIndex;

  // Pixels per point: follows the rendered preview width.
  useEffect(() => {
    if (!open || !image) return;
    const measure = () => setScale(measureScale(image, size.width));
    measure();
    image.addEventListener('load', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(image);
    return () => {
      image.removeEventListener('load', measure);
      observer?.disconnect();
    };
  }, [open, image, size.width]);

  useLayoutEffect(() => {
    setBoxVars(stage, box, size.height, scale);
  }, [stage, box, size.height, scale]);

  function choosePage(index: number) {
    if (index === pageIndex) return;
    drag.current = null;
    setScale(0);
    setBroken(null);
    setPageIndex(index);
    setBox(defaultDisplayBox(placement.pages[index]));
  }

  function startDrag(handle: Handle, e: PointerEvent<HTMLElement>) {
    if (busy || !ready || drag.current || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // preventDefault stops the browser focusing the box: do it so arrow keys work next.
    boxRef.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { handle, startX: e.clientX, startY: e.clientY, box, pointerId: e.pointerId };
  }

  function moveDrag(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || !(scale > 0)) return;
    // Screen y grows downward; page points grow upward.
    setBox(dragBox(d.box, d.handle, (e.clientX - d.startX) / scale, -(e.clientY - d.startY) / scale, page));
  }

  function endDrag(e: PointerEvent<HTMLElement>) {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  }

  function onBoxKey(e: KeyboardEvent<HTMLDivElement>) {
    if (busy) return;
    const next = nudge(box, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    setBox(clampDisplayBox(next, page));
  }

  const confirm = () => onConfirm({ signPage: pageIndex + 1, box: roundBox(toStored(box, page)) });

  return (
    <Dialog
      isOpen={open}
      onClose={() => { if (!busy) onClose(); }}
      size="xl"
      ariaLabel="Place the customer's signature"
      header={(
        <div>
          <h2 className="text-base font-semibold text-ink">Place the customer&apos;s signature</h2>
          <p className="truncate text-xs text-neutral-600" title={signing.originalFilename}>{signing.originalFilename}</p>
        </div>
      )}
      footer={(
        <ModalFooter
          primaryLabel="Confirm"
          onPrimary={confirm}
          disabled={!ready}
          loading={busy}
          cancelLabel="Cancel signing"
          onCancel={onCancelSigning}
          secondary={(
            <Button type="button" variant="command" onClick={() => setBox(defaultDisplayBox(page))} disabled={busy || !ready}>
              Reset to default
            </Button>
          )}
        />
      )}
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row">
        <ol aria-label="Pages" className="flex shrink-0 gap-2 overflow-x-auto sm:w-24 sm:flex-col sm:overflow-y-auto">
          {placement.pageImageUrls.map((url, i) => (
            <li key={url} className="shrink-0">
              <button
                type="button"
                onClick={() => choosePage(i)}
                aria-pressed={i === pageIndex}
                aria-label={`Page ${i + 1}`}
                disabled={busy}
                // flat-allow: page thumbnail picker
                className={`interactive dashboard-touch block w-16 overflow-hidden rounded-md border-2 border-transparent aria-pressed:border-[var(--color-primary)] sm:w-full ${FOCUS_RING}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-scoped preview route */}
                <img src={url} alt="" className="block w-full" loading="lazy" />
                <span className="block py-0.5 text-center text-xs text-neutral-700">{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="min-w-0 flex-1">
          <p className="mb-2 text-xs text-neutral-600">
            Drag the box onto the Hirer&apos;s signature line, or use the arrow keys (Shift for bigger steps). Page {pageIndex + 1} of {placement.pages.length}.
          </p>
          <div ref={setStage} className="relative select-none" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-scoped preview route */}
            <img
              ref={setImage}
              key={pageIndex}
              src={placement.pageImageUrls[pageIndex]}
              alt={`Page ${pageIndex + 1} of the agreement`}
              className="block w-full"
              draggable={false}
              onError={() => setBroken(pageIndex)}
            />
            {broken === pageIndex ? (
              <p role="alert" className="py-6 text-center text-sm text-[var(--status-danger-fg)]">
                This page&apos;s preview couldn&apos;t be loaded. Pick another page or cancel signing.
              </p>
            ) : !ready ? (
              <p role="status" className="py-2 text-center text-xs text-neutral-600">Loading the page preview…</p>
            ) : (
              <div
                ref={boxRef}
                role="group"
                tabIndex={0}
                aria-label="Signature box. Arrow keys move it, Shift moves further."
                aria-roledescription="draggable box"
                data-testid="signature-box"
                onKeyDown={onBoxKey}
                onPointerDown={e => startDrag('move', e)}
                // flat-allow: draggable signature box on the page preview
                className={`absolute left-[var(--box-x)] top-[var(--box-y)] h-[var(--box-h)] w-[var(--box-w)] cursor-move touch-none border-2 border-dashed border-[var(--color-primary)] bg-[var(--color-primary-50)]/40 ${FOCUS_RING}`}
              >
                <span className="pointer-events-none absolute inset-x-0 top-1 text-center text-xs font-semibold text-ink">Signature</span>
                {CORNERS.map(c => (
                  <span
                    key={c.handle}
                    aria-hidden
                    data-handle={c.handle}
                    onPointerDown={e => startDrag(c.handle, e)}
                    // flat-allow: resize handle (the ::before widens the touch target)
                    className={`absolute size-3 touch-none rounded-sm border border-ink bg-surface before:absolute before:-inset-2 before:content-[''] ${c.className}`}
                  />
                ))}
              </div>
            )}
          </div>
          <p aria-live="polite" className="sr-only">
            {ready ? `Signature box at ${Math.round(box.x)}, ${Math.round(box.y)} points, ${Math.round(box.w)} by ${Math.round(box.h)}.` : ''}
          </p>
        </div>
      </div>
    </Dialog>
  );
}
