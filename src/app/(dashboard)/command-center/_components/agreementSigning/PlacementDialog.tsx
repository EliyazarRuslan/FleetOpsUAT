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

const CORNERS: { handle: Exclude<Handle, 'move'>; className: string; label: string }[] = [
  { handle: 'nw', className: '-left-1.5 -top-1.5 cursor-nwse-resize', label: 'top left' },
  { handle: 'ne', className: '-right-1.5 -top-1.5 cursor-nesw-resize', label: 'top right' },
  { handle: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize', label: 'bottom left' },
  { handle: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize', label: 'bottom right' },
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
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const drag = useRef<Drag | null>(null);
  const page = placement.pages[pageIndex];
  const size = displaySize(page);

  // Pixels per point: follows the rendered preview width.
  useEffect(() => {
    const img = imageRef.current;
    if (!open || !img) return;
    const measure = () => setScale(img.clientWidth > 0 ? img.clientWidth / size.width : 0);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(img);
    return () => observer.disconnect();
  }, [open, size.width, pageIndex]);

  useLayoutEffect(() => {
    setBoxVars(stageRef.current, box, size.height, scale);
  }, [box, size.height, scale]);

  function choosePage(index: number) {
    setPageIndex(index);
    setBox(defaultDisplayBox(placement.pages[index]));
  }

  const place = (next: Box) => setBox(clampDisplayBox(next, page));

  function startDrag(handle: Handle, e: PointerEvent<HTMLElement>) {
    if (busy) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { handle, startX: e.clientX, startY: e.clientY, box, pointerId: e.pointerId };
  }

  function moveDrag(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || !(scale > 0)) return;
    // Screen y grows downward; page points grow upward.
    place(dragBox(d.box, d.handle, (e.clientX - d.startX) / scale, -(e.clientY - d.startY) / scale));
  }

  function endDrag(e: PointerEvent<HTMLElement>) {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  }

  function onBoxKey(e: KeyboardEvent<HTMLDivElement>) {
    const next = nudge(box, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    place(next);
  }

  const confirm = () => onConfirm({ signPage: pageIndex + 1, box: roundBox(toStored(box, page)) });

  return (
    <Dialog
      isOpen={open}
      onClose={onClose}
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
          loading={busy}
          cancelLabel="Cancel signing"
          onCancel={onCancelSigning}
          secondary={(
            <Button type="button" variant="command" onClick={() => setBox(defaultDisplayBox(page))} disabled={busy}>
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
          <div ref={stageRef} className="relative select-none touch-none" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-scoped preview route */}
            <img ref={imageRef} src={placement.pageImageUrls[pageIndex]} alt={`Page ${pageIndex + 1} of the agreement`} className="block w-full" draggable={false} onLoad={() => imageRef.current && setScale(imageRef.current.clientWidth / size.width)} />
            <div
              role="group"
              tabIndex={0}
              aria-label="Signature box. Arrow keys move it, Shift moves further."
              aria-roledescription="draggable box"
              data-testid="signature-box"
              onKeyDown={onBoxKey}
              onPointerDown={e => startDrag('move', e)}
              // flat-allow: draggable signature box on the page preview
              className={`absolute left-[var(--box-x)] top-[var(--box-y)] h-[var(--box-h)] w-[var(--box-w)] cursor-move border-2 border-dashed border-[var(--color-primary)] bg-[var(--color-primary-50)]/40 ${FOCUS_RING}`}
            >
              <span className="pointer-events-none absolute inset-x-0 top-1 text-center text-xs font-semibold text-ink">Signature</span>
              {CORNERS.map(c => (
                <span
                  key={c.handle}
                  aria-hidden
                  data-handle={c.handle}
                  onPointerDown={e => startDrag(c.handle, e)}
                  // flat-allow: resize handle
                  className={`absolute size-3 rounded-sm border border-ink bg-surface ${c.className}`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
