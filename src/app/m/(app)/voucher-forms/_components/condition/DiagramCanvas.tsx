'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import { getDiagram } from '@/lib/vehicleCondition/diagrams';
import { exteriorSheet, sheetToView, sheetToViewIn, singleSheet, viewToSheet, type SheetLayout } from '@/lib/vehicleCondition/diagrams/sheet';
import type { DiagramType, DiagramView } from '@/lib/vehicleCondition/types';
import DiagramSvg from './DiagramSvg';
import MarkList from './MarkList';
import MarkPin from './MarkPin';
import { AddMarkButton, PinLegend, ZoomControls } from './CanvasChrome';
import { useCanvasGestures } from './useCanvasGestures';
import { clampUnit, markNumbers, markSummary, pinTone, VIEW_LABEL, zoneId, zoneLabel, type MarkView } from './markModel';
import { clientToDiagram, projectToWindow, visibleBox } from './viewport';
import { CspDiv } from '@/components/security/Csp';

export interface DiagramCanvasProps {
  diagramType: DiagramType;
  /** Every mark on every view, in creation order (baseline marks carry `fromBaseline`). */
  marks: readonly MarkView[];
  selectedId: string | null;
  onAddAt: (view: DiagramView, x: number, y: number) => void;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  readOnly?: boolean;
  /** Major marks still missing a photo — pins + list carry a "needs photo" cue. */
  needsPhotoIds?: ReadonlySet<string>;
  /** Parent-side event for the live region (e.g. "Mark 3 deleted"). */
  announcement?: string;
  initialView?: DiagramView;
}

/** The two drawings: the unfolded outside of the vehicle, and the cabin. */
type Sheet = 'EXTERIOR' | 'INTERIOR';

const NO_IDS: ReadonlySet<string> = new Set();
/** A tap this close to a drawing (sheet units) still lands on it. */
const TAP_REACH = 10;

const sheetOf = (view: DiagramView): Sheet => (view === 'INTERIOR' ? 'INTERIOR' : 'EXTERIOR');

/**
 * The CCR's damage drawing: the whole outside of the vehicle on one sheet —
 * tap where the damage is, drag a pin to correct it, pinch to close in and
 * drag to move around. The list under the drawing is the same marks for
 * keyboard and screen-reader users.
 */
export default function DiagramCanvas({
  diagramType, marks, selectedId, onAddAt, onSelect, onMove,
  readOnly = false, needsPhotoIds = NO_IDS, announcement = '', initialView = 'LEFT',
}: DiagramCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [sheet, setSheet] = useState<Sheet>(() => sheetOf(initialView));
  /** A pin being dragged, in the sheet's 0–1 space. */
  const [drag, setDrag] = useState<{ id: string; sx: number; sy: number } | null>(null);
  const [message, setMessage] = useState('');

  const diagram = getDiagram(diagramType);
  const layout: SheetLayout = useMemo(
    () => (sheet === 'INTERIOR' ? singleSheet(diagram.views.INTERIOR) : exteriorSheet(diagram)),
    [diagram, sheet],
  );
  const numbers = useMemo(() => markNumbers(marks), [marks]);
  const interiorCount = marks.filter((m) => m.view === 'INTERIOR').length;
  const selected = marks.find((m) => m.id === selectedId) ?? null;

  const addAt = (point: { view: DiagramView; x: number; y: number }) => {
    const pt = { view: point.view, x: clampUnit(point.x), y: clampUnit(point.y) };
    onAddAt(pt.view, pt.x, pt.y);
    setMessage(`Mark ${marks.length + 1} added on ${zoneLabel(diagramType, pt)}. Choose the damage.`);
  };
  /** Client point → the sheet's 0–1 space. */
  const toSheet = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    return svg ? clientToDiagram(svg, clientX, clientY, layout, gestures.viewport) : { x: 0.5, y: 0.5 };
  };
  const switchSheet = (next: Sheet) => {
    setSheet(next);
    gestures.resetZoom();
  };
  const gestures = useCanvasGestures({
    svgRef,
    enabled: !readOnly,
    onTap: (cx, cy) => {
      const p = toSheet(cx, cy);
      const hit = sheetToView(layout, p.x, p.y, TAP_REACH);
      if (hit) addAt(hit);
    },
    // Every view is on the sheet — a sideways drag at 1× changes nothing.
    onSwipe: () => {},
  });

  /** A sheet point as a position on the mark's own view (a pin never leaves its view). */
  const onOwnView = (m: MarkView, sx: number, sy: number) => {
    const p = sheetToViewIn(layout, m.view, sx, sy);
    return p ? { view: m.view, x: clampUnit(p.x), y: clampUnit(p.y) } : null;
  };
  const moveTo = (id: string, sx: number, sy: number) => {
    const m = marks.find((k) => k.id === id);
    const pt = m ? onOwnView(m, sx, sy) : null;
    if (!pt) return;
    onMove(id, pt.x, pt.y);
    setMessage(`Mark ${numbers.get(id)} moved to ${zoneLabel(diagramType, pt)}.`);
  };
  const nudge = (id: string, dx: number, dy: number) => {
    const m = marks.find((k) => k.id === id);
    const at = m ? viewToSheet(layout, m) : null;
    if (at) moveTo(id, at.x + dx, at.y + dy);
  };
  /** The view nearest the middle of the window — where a no-tap mark lands. */
  const centre = sheetToView(layout, gestures.viewport.cx, gestures.viewport.cy, Infinity);
  const onBoardKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (readOnly || e.target !== e.currentTarget || e.key !== 'Enter' || !centre) return;
    e.preventDefault();
    addAt(centre);
  };

  const box = visibleBox(layout, gestures.viewport);
  const ratio = layout.w / layout.h;
  const onSheet = marks.filter((m) => sheetOf(m.view) === sheet);
  const highlight = selected && sheetOf(selected.view) === sheet ? { view: selected.view, zoneId: zoneId(diagramType, selected) } : null;
  const sheetName = sheet === 'INTERIOR' ? 'Interior' : 'Exterior';

  return (
    <div className="flex flex-col gap-3">
      <SegmentedTabs<Sheet>
        label="Drawing"
        value={sheet}
        onChange={switchSheet}
        options={[
          { value: 'EXTERIOR', label: countLabel('Exterior', marks.length - interiorCount) },
          { value: 'INTERIOR', label: countLabel('Interior', interiorCount) },
        ]}
      />
      <div
        role="group"
        aria-label={`${sheetName} drawing`}
        // Focusable so keyboard users can add (Enter) — pins take arrows themselves.
        tabIndex={readOnly ? -1 : 0}
        aria-description={readOnly ? undefined : 'Press Enter to add a mark at the centre. Arrow keys move a focused pin.'}
        onKeyDown={onBoardKey}
        className="interactive relative flex items-center justify-center overflow-hidden py-12 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] bg-[radial-gradient(var(--color-neutral-300)_0.75px,transparent_0.75px)] bg-size-[14px_14px]"
      >
        <span aria-hidden className="pointer-events-none absolute left-3 top-3 font-mono text-3xs font-semibold uppercase tracking-eyebrow text-neutral-500">
          {sheetName}
          {gestures.viewport.scale > 1 ? ` · ${gestures.viewport.scale.toFixed(1)}×` : ''}
        </span>
        <CspDiv
          key={sheet}
          className="relative motion-safe:animate-[fade-in_0.24s_ease-out]"
          style={{ width: `min(100% - 0.5rem, (${boardHeight(sheet)} - 6rem) * ${ratio})`, aspectRatio: `${ratio}` }}
        >
          <DiagramSvg
            ref={svgRef}
            layout={layout}
            box={box}
            highlight={highlight}
            label={`${diagram.label}, ${sheetName.toLowerCase()}, ${onSheet.length} ${onSheet.length === 1 ? 'mark' : 'marks'}`}
            interactive={!readOnly}
            touchAction={gestures.viewport.scale > 1 ? 'none' : 'pan-y'}
            {...gestures.handlers}
          />
          <div className="pointer-events-none absolute inset-0 overflow-hidden [&>*]:pointer-events-auto">
            {layout.labels.map((label) => {
              const { fx, fy } = projectToWindow(gestures.viewport, label.x, label.y);
              if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
              return (
                <CspDiv
                  key={label.view}
                  aria-hidden
                  className={`!pointer-events-none absolute -translate-y-1/2 whitespace-nowrap font-mono text-3xs font-semibold uppercase tracking-eyebrow text-neutral-500 ${LABEL_ALIGN[label.align]}`}
                  style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }}
                >
                  {VIEW_LABEL[label.view]}
                </CspDiv>
              );
            })}
            {onSheet.map((m) => {
              const held = drag?.id === m.id ? onOwnView(m, drag.sx, drag.sy) : null;
              const at = viewToSheet(layout, held ?? m);
              if (!at) return null;
              const { fx, fy } = projectToWindow(gestures.viewport, at.x, at.y);
              if (fx < -0.02 || fx > 1.02 || fy < -0.02 || fy > 1.02) return null;
              const n = numbers.get(m.id) ?? 0;
              return (
                <MarkPin
                  key={m.id}
                  id={m.id}
                  number={n}
                  tone={pinTone(m)}
                  fx={fx}
                  fy={fy}
                  label={`Mark ${markSummary(diagramType, m, n)}${needsPhotoIds.has(m.id) ? ', needs a photo' : ''}`}
                  selected={m.id === selectedId}
                  needsPhoto={needsPhotoIds.has(m.id)}
                  movable={!readOnly && !m.fromBaseline}
                  readOnly={readOnly}
                  toDiagram={toSheet}
                  onSelect={onSelect}
                  onDrag={(id, sx, sy) => setDrag({ id, sx, sy })}
                  onDrop={(id, sx, sy) => {
                    setDrag(null);
                    moveTo(id, sx, sy);
                  }}
                  onNudge={nudge}
                />
              );
            })}
          </div>
        </CspDiv>
        {!readOnly && <ZoomControls scale={gestures.viewport.scale} onZoom={gestures.zoomBy} onReset={gestures.resetZoom} />}
      </div>
      <PinLegend showBaseline={marks.some((m) => m.fromBaseline)} />
      {!readOnly && centre && <AddMarkButton view={VIEW_LABEL[centre.view]} onAdd={() => addAt(centre)} />}
      <MarkList
        diagramType={diagramType}
        marks={marks}
        numbers={numbers}
        selectedId={selectedId}
        needsPhotoIds={needsPhotoIds}
        readOnly={readOnly}
        onSelect={(id) => {
          const m = marks.find((k) => k.id === id);
          if (m && sheetOf(m.view) !== sheet) switchSheet(sheetOf(m.view));
          onSelect(id);
        }}
      />
      <p aria-live="polite" role="status" className="sr-only">
        {message}
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

const LABEL_ALIGN = { start: '', center: '-translate-x-1/2', end: '-translate-x-full pr-2' } as const;

const countLabel = (name: string, count: number): string => (count > 0 ? `${name} · ${count}` : name);

/** Drawing-board height cap: the unfolded sheet needs more room than the cabin plan. */
function boardHeight(sheet: Sheet): string {
  return sheet === 'EXTERIOR' ? 'min(38rem, 72dvh)' : 'min(32rem, 62dvh)';
}
