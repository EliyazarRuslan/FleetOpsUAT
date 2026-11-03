'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { getDiagram } from '@/lib/vehicleCondition/diagrams';
import { DIAGRAM_VIEWS, type DiagramType, type DiagramView } from '@/lib/vehicleCondition/types';
import DiagramSvg from './DiagramSvg';
import MarkList from './MarkList';
import MarkPin from './MarkPin';
import ViewSwitcher from './ViewSwitcher';
import { AddMarkButton, PinLegend, ZoomControls } from './CanvasChrome';
import { useCanvasGestures } from './useCanvasGestures';
import { clampUnit, markNumbers, markSummary, pinTone, viewCounts, VIEW_LABEL, zoneId, zoneLabel, type MarkView } from './markModel';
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

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The CCR's damage drawing: pick a view, tap where the damage is, drag a pin
 * to correct it, pinch to zoom for precision. The list under the drawing is
 * the same marks for keyboard and screen-reader users.
 */
export default function DiagramCanvas({
  diagramType, marks, selectedId, onAddAt, onSelect, onMove,
  readOnly = false, needsPhotoIds = NO_IDS, announcement = '', initialView = 'LEFT',
}: DiagramCanvasProps) {
  const panelId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<DiagramView>(initialView);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [message, setMessage] = useState('');

  const def = getDiagram(diagramType).views[view];
  const numbers = useMemo(() => markNumbers(marks), [marks]);
  const counts = useMemo(() => viewCounts(marks), [marks]);
  const selected = marks.find((m) => m.id === selectedId) ?? null;

  const addAt = (x: number, y: number) => {
    const pt = { view, x: clampUnit(x), y: clampUnit(y) };
    onAddAt(view, pt.x, pt.y);
    setMessage(`Mark ${marks.length + 1} added on ${zoneLabel(diagramType, pt)}. Choose the damage.`);
  };
  const toDiagram = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    return svg ? clientToDiagram(svg, clientX, clientY, def.viewBox, gestures.viewport) : { x: 0.5, y: 0.5 };
  };
  const switchView = (next: DiagramView) => {
    setView(next);
    gestures.resetZoom();
  };
  const gestures = useCanvasGestures({
    svgRef,
    enabled: !readOnly,
    onTap: (cx, cy) => {
      const p = toDiagram(cx, cy);
      if (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) addAt(p.x, p.y);
    },
    onSwipe: (dir) => {
      const i = DIAGRAM_VIEWS.indexOf(view) + (dir === 'next' ? 1 : -1);
      switchView(DIAGRAM_VIEWS[(i + DIAGRAM_VIEWS.length) % DIAGRAM_VIEWS.length]);
    },
  });

  const moveTo = (id: string, x: number, y: number) => {
    const m = marks.find((k) => k.id === id);
    if (!m) return;
    const pt = { view: m.view, x: clampUnit(x), y: clampUnit(y) };
    onMove(id, pt.x, pt.y);
    setMessage(`Mark ${numbers.get(id)} moved to ${zoneLabel(diagramType, pt)}.`);
  };
  const nudge = (id: string, dx: number, dy: number) => {
    const m = marks.find((k) => k.id === id);
    if (m) moveTo(id, m.x + dx, m.y + dy);
  };
  const onBoardKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (readOnly || e.target !== e.currentTarget || e.key !== 'Enter') return;
    e.preventDefault();
    const c = { x: gestures.viewport.cx, y: gestures.viewport.cy };
    addAt(c.x, c.y);
  };

  const box = visibleBox(def.viewBox, gestures.viewport);
  const ratio = def.viewBox.w / def.viewBox.h;
  const onView = marks.filter((m) => m.view === view);
  const highlight = selected && selected.view === view ? zoneId(diagramType, selected) : null;

  return (
    <div className="flex flex-col gap-3">
      <ViewSwitcher value={view} counts={counts} onChange={switchView} panelId={panelId} />
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${panelId}-tab-${view}`}
        // Focusable so keyboard users can add (Enter) — pins take arrows themselves.
        tabIndex={readOnly ? -1 : 0}
        aria-description={readOnly ? undefined : 'Press Enter to add a mark at the centre. Arrow keys move a focused pin.'}
        onKeyDown={onBoardKey}
        className="interactive relative flex items-center justify-center overflow-hidden py-12 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] bg-[radial-gradient(var(--color-neutral-300)_0.75px,transparent_0.75px)] bg-size-[14px_14px]"
      >
        <span aria-hidden className="pointer-events-none absolute left-3 top-3 font-mono text-3xs font-semibold uppercase tracking-eyebrow text-neutral-500">
          {VIEW_LABEL[view]}
          {gestures.viewport.scale > 1 ? ` · ${gestures.viewport.scale.toFixed(1)}×` : ''}
        </span>
        <CspDiv
          key={view}
          className="relative motion-safe:animate-[fade-in_0.24s_ease-out]"
          style={{ width: `min(100% - 0.5rem, (${boardHeight(ratio)} - 6rem) * ${ratio})`, aspectRatio: `${ratio}` }}
        >
          <DiagramSvg
            ref={svgRef}
            def={def}
            box={box}
            highlightZoneId={highlight}
            label={`${getDiagram(diagramType).label}, ${VIEW_LABEL[view]} view, ${onView.length} ${onView.length === 1 ? 'mark' : 'marks'}`}
            interactive={!readOnly}
            touchAction={gestures.viewport.scale > 1 ? 'none' : 'pan-y'}
            {...gestures.handlers}
          />
          <div className="pointer-events-none absolute inset-0 overflow-hidden [&>*]:pointer-events-auto">
            {onView.map((m) => {
              const at = drag?.id === m.id ? drag : m;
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
                  toDiagram={toDiagram}
                  onSelect={onSelect}
                  onDrag={(id, x, y) => setDrag({ id, x: clampUnit(x), y: clampUnit(y) })}
                  onDrop={(id, x, y) => {
                    setDrag(null);
                    moveTo(id, x, y);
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
      {!readOnly && (
        <AddMarkButton
          view={VIEW_LABEL[view]}
          onAdd={() => addAt(gestures.viewport.cx, gestures.viewport.cy)}
        />
      )}
      <MarkList
        diagramType={diagramType}
        marks={marks}
        numbers={numbers}
        selectedId={selectedId}
        needsPhotoIds={needsPhotoIds}
        readOnly={readOnly}
        onSelect={(id) => {
          const m = marks.find((k) => k.id === id);
          if (m && m.view !== view) switchView(m.view);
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

/** Drawing-board height cap: plan views (tall) get more room than side / end views. */
function boardHeight(ratio: number): string {
  return ratio < 1 ? 'min(32rem, 62dvh)' : 'min(24rem, 56dvh)';
}
