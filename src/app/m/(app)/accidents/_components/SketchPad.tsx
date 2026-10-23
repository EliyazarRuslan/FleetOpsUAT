'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import {
  addStamp, beginStroke, clear, drawSketch, emptySketch, extendStroke, hasStamp, isBlank, rotateLastStamp, undo,
  type Point, type SketchColours, type SketchModel, type Tool,
} from '@/lib/accidents/mobile/sketchModel';

interface SketchPadProps {
  /** Fires with the PNG after every completed change; null once the sketch is blank. */
  onChange: (blob: Blob | null) => void;
  disabled?: boolean;
}

const TOOLS: ReadonlyArray<{ id: Tool; label: string }> = [
  { id: 'pen', label: 'Pen' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'car', label: 'Car' },
  { id: 'arrow', label: 'Arrow' },
];

/** Shared blank start (the model is immutable, so one instance is safe to reuse). */
const BLANK: SketchModel = emptySketch();

const BUTTON =
  'interactive min-h-11 min-w-11 rounded-lg border px-3 text-mobile-label font-semibold disabled:opacity-40';

/** Canvas 2D can't read CSS variables — resolve the design tokens at paint time. */
function tokenColours(): SketchColours {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    ink: read('--color-charcoal', 'black'),
    grid: read('--color-warm-border', 'lightgray'),
    background: read('--color-surface-raised', 'white'),
  };
}

function pointFrom(event: React.PointerEvent<HTMLCanvasElement>): Point {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
}

/**
 * Sketch plan for the accident statement: a grid like the paper SAS, finger
 * pen, eraser, lettered car and arrow stamps (tap to place, Rotate turns the
 * last one), Undo and Clear. Pointer events cover touch, pen and mouse; the
 * backing store is scaled by devicePixelRatio and the normalised model replays
 * on resize.
 */
export default function SketchPad({ onChange, disabled = false }: SketchPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modelRef = useRef<SketchModel>(BLANK);
  const drawingRef = useRef(false);
  const [model, setModel] = useState<SketchModel>(BLANK);
  const [tool, setTool] = useState<Tool>('pen');

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawSketch(ctx, modelRef.current, canvas.width / ratio, canvas.height / ratio, tokenColours());
  }, []);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    paint();
  }, [paint]);

  useEffect(() => {
    resize();
    const observer = new ResizeObserver(resize);
    const canvas = canvasRef.current;
    if (canvas) observer.observe(canvas);
    return () => observer.disconnect();
  }, [resize]);

  /** Apply a new model: repaint now, and optionally export it. */
  const commit = useCallback((next: SketchModel, emit: boolean) => {
    modelRef.current = next;
    setModel(next);
    paint();
    if (!emit) return;
    const canvas = canvasRef.current;
    if (!canvas || isBlank(next)) onChange(null);
    else canvas.toBlob((blob) => onChange(blob), 'image/png');
  }, [onChange, paint]);

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    event.preventDefault();
    const point = pointFrom(event);
    if (tool === 'car' || tool === 'arrow') {
      commit(addStamp(modelRef.current, tool, point), true);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    commit(beginStroke(modelRef.current, tool, point), false);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || !drawingRef.current) return;
    event.preventDefault();
    commit(extendStroke(modelRef.current, pointFrom(event)), false);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    drawingRef.current = false;
    commit(modelRef.current, true);
  }

  const blank = isBlank(model);

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
      <div role="toolbar" aria-label="Sketch tools" className="flex flex-wrap gap-2">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tool === t.id}
            disabled={disabled}
            onClick={() => setTool(t.id)}
            className={cn(
              BUTTON,
              tool === t.id
                ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-charcoal'
                : 'border-[var(--color-warm-border)] bg-white text-neutral-700',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerUp}
        role="img"
        aria-label="Sketch plan — draw the roads and vehicles with your finger"
        className={cn(
          'aspect-[4/3] w-full touch-none rounded-lg border border-[var(--color-warm-border)] bg-white',
          disabled && 'opacity-60',
        )}
      />
      <p className="text-mobile-support text-neutral-600">
        {tool === 'car' || tool === 'arrow' ? 'Tap the sketch to place it. Rotate turns the last one.' : 'Draw with your finger.'}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => commit(rotateLastStamp(modelRef.current), true)}
          disabled={disabled || !hasStamp(model)}
          className={cn(BUTTON, 'border-[var(--color-warm-border)] bg-white text-neutral-700')}
        >
          Rotate
        </button>
        <button
          type="button"
          onClick={() => commit(undo(modelRef.current), true)}
          disabled={disabled || blank}
          className={cn(BUTTON, 'border-[var(--color-warm-border)] bg-white text-neutral-700')}
        >
          Undo
        </button>
        <button
          type="button"
          onClick={() => commit(clear(), true)}
          disabled={disabled || blank}
          className={cn(BUTTON, 'border-[var(--color-warm-border)] bg-white text-neutral-700')}
        >
          Clear
        </button>
      </div>
    </div>
  );
}
