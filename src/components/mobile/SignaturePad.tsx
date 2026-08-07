'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface SignaturePadProps {
  /** Fires with the PNG blob after every completed stroke; null once cleared. */
  onChange: (blob: Blob | null) => void;
  disabled?: boolean;
  /** Tailwind height for the drawing surface — default suits a phone. */
  heightClass?: string;
}

/** One continuous pen-down…pen-up trace, in CSS pixels. */
type Stroke = { x: number; y: number }[];

// Canvas 2D takes literal colors — it can't read CSS custom properties. These
// mirror --color-charcoal and --color-surface-raised.
const INK = '#1C1C1E';
const PAPER = '#FFFFFF';
const LINE_WIDTH = 2.4;

/**
 * Customer-facing signature capture. Pointer events cover pen, touch and mouse
 * on one code path; the canvas backing store is scaled by devicePixelRatio so
 * strokes stay crisp on retina phones, and strokes are stored as point lists so
 * Undo and a resize both replay rather than reconstruct.
 */
export default function SignaturePad({
  onChange,
  disabled = false,
  heightClass = 'h-44',
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const currentRef = useRef<Stroke | null>(null);
  // Mirrors strokesRef for render decisions (hint visibility, button enabling).
  const [strokeCount, setStrokeCount] = useState(0);

  /** Repaint every stored stroke onto a cleared surface. */
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const ratio = window.devicePixelRatio || 1;
    const width = canvas.width / ratio;
    const height = canvas.height / ratio;

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = INK;
    ctx.lineWidth = LINE_WIDTH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokesRef.current) {
      if (stroke.length === 0) continue;
      if (stroke.length === 1) {
        // A tap — draw the dot the signer intended.
        ctx.beginPath();
        ctx.arc(stroke[0].x, stroke[0].y, LINE_WIDTH / 2, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        continue;
      }
      // Quadratic curves through stroke midpoints — smooths the polyline that
      // raw pointer samples produce without lagging behind the pen.
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length - 1; i += 1) {
        const midX = (stroke[i].x + stroke[i + 1].x) / 2;
        const midY = (stroke[i].y + stroke[i + 1].y) / 2;
        ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, midX, midY);
      }
      const last = stroke[stroke.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
  }, []);

  /** Size the backing store to the element's CSS box × dpr, then repaint. */
  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    redraw();
  }, [redraw]);

  useEffect(() => {
    resize();
    const observer = new ResizeObserver(resize);
    const canvas = canvasRef.current;
    if (canvas) observer.observe(canvas);
    return () => observer.disconnect();
  }, [resize]);

  /** Export the current surface, or null when nothing has been drawn. */
  const emit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (strokesRef.current.length === 0) {
      onChange(null);
      return;
    }
    canvas.toBlob((blob) => onChange(blob), 'image/png');
  }, [onChange]);

  function pointFrom(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    currentRef.current = [pointFrom(event)];
    strokesRef.current = [...strokesRef.current, currentRef.current];
    setStrokeCount(strokesRef.current.length);
    redraw();
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || !currentRef.current) return;
    event.preventDefault();
    currentRef.current.push(pointFrom(event));
    redraw();
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!currentRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    currentRef.current = null;
    emit();
  }

  function clear() {
    strokesRef.current = [];
    currentRef.current = null;
    setStrokeCount(0);
    redraw();
    onChange(null);
  }

  function undo() {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redraw();
    emit();
  }

  const isEmpty = strokeCount === 0;

  return (
    <div>
      <div className="relative">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          aria-label="Signature pad — sign with your finger or a stylus"
          className={`w-full touch-none rounded-lg border border-[var(--color-warm-border)] bg-white ${heightClass} ${
            disabled ? 'opacity-60' : ''
          }`}
        />
        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1">
            <svg
              className="size-6 text-neutral-300"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.7}
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z"
              />
            </svg>
            <span className="text-xs font-medium tracking-label text-neutral-400">Sign here</span>
          </div>
        )}
      </div>

      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          onClick={undo}
          disabled={disabled || isEmpty}
          className="interactive min-h-[36px] rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-xs font-medium text-neutral-600 disabled:opacity-40"
        >
          Undo
        </button>
        <button
          type="button"
          onClick={clear}
          disabled={disabled || isEmpty}
          className="interactive min-h-[36px] rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-xs font-medium text-neutral-600 disabled:opacity-40"
        >
          Clear
        </button>
      </div>
    </div>
  );
}
