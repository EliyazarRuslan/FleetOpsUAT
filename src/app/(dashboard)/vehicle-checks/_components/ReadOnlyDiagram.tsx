'use client';

import { useId, useState } from 'react';
import { getDiagram } from '@/lib/vehicleCondition/diagrams';
import { DIAGRAM_VIEWS, type DiagramType, type DiagramView } from '@/lib/vehicleCondition/types';
import { cn } from '@/lib/utils';
import { DAMAGE_LABEL, MARK_STATUS_LABEL, pinToneOf, VIEW_LABEL, type PinTone } from '../_lib/format';
import type { CheckMark } from '../_lib/types';

interface ReadOnlyDiagramProps {
  diagramType: DiagramType;
  marks: readonly CheckMark[];
  /** 1-based mark numbers (shared with the marks table). */
  numbers: ReadonlyMap<string, number>;
}

/** Pin colours — semantic tokens only (same language as the mobile canvas and the PDF). */
const PIN: Record<PinTone, { fill: string; stroke: string; text: string; dash?: string }> = {
  major: { fill: 'var(--color-danger)', stroke: 'var(--status-danger-fg)', text: 'var(--color-surface-raised)' },
  minor: { fill: 'var(--status-warning-bg)', stroke: 'var(--color-warning)', text: 'var(--status-warning-fg)' },
  existing: { fill: 'var(--color-neutral-200)', stroke: 'var(--color-neutral-400)', text: 'var(--color-neutral-600)' },
  resolved: { fill: 'var(--color-surface-raised)', stroke: 'var(--color-neutral-400)', text: 'var(--color-neutral-500)', dash: '3 2' },
};

/** Sides first (most damage lives there), then ends, top, interior. */
const OPEN_ORDER: readonly DiagramView[] = ['LEFT', 'RIGHT', 'FRONT', 'REAR', 'TOP', 'INTERIOR'];

/** First view with marks, else the left side — the drawer opens where the damage is. */
function initialView(marks: readonly CheckMark[]): DiagramView {
  return OPEN_ORDER.find((v) => marks.some((m) => m.view === v)) ?? 'LEFT';
}

/**
 * The capture's drawing, read-only: one registry view at a time (tabs carry a
 * mark count), numbered pins at the recorded spots. Same outline paths as the
 * mobile canvas and the PDF.
 */
export default function ReadOnlyDiagram({ diagramType, marks, numbers }: ReadOnlyDiagramProps) {
  const tabsId = useId();
  const [view, setView] = useState<DiagramView>(() => initialView(marks));
  const def = getDiagram(diagramType).views[view];
  const { w, h } = def.viewBox;
  const [outline, ...details] = def.paths;
  const r = Math.max(w, h) * 0.032;
  const here = marks.filter((m) => m.view === view);

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Diagram view" className="flex flex-wrap gap-1">
        {DIAGRAM_VIEWS.map((v) => {
          const count = marks.filter((m) => m.view === v).length;
          const active = v === view;
          return (
            <button
              key={v}
              type="button"
              role="tab"
              id={`${tabsId}-${v}`}
              aria-selected={active}
              aria-controls={`${tabsId}-panel`}
              onClick={() => setView(v)}
              className={cn(
                'dashboard-control interactive inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium',
                active ? 'bg-inverse text-on-inverse' : 'text-neutral-600 hover:bg-[var(--color-muted-bg)]',
              )}
            >
              {VIEW_LABEL[v]}
              {count > 0 && <span className="tabular-nums opacity-80">{count}</span>}
            </button>
          );
        })}
      </div>
      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${view}`}
        // flat-allow: the vehicle diagram keeps its frame
        className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3"
      >
        <svg
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={`${VIEW_LABEL[view]} view, ${here.length} mark${here.length === 1 ? '' : 's'}`}
          className={cn('mx-auto block w-full', w > h ? 'max-h-72' : 'max-h-96')}
          data-testid="readonly-diagram"
        >
          <path d={outline} fill="var(--color-surface-raised)" stroke="var(--color-charcoal)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <g fill="none" stroke="var(--color-neutral-600)" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round">
            {[...new Set(details)].map((d) => <path key={d} d={d} vectorEffect="non-scaling-stroke" />)}
          </g>
          {here.map((m) => {
            const tone = PIN[pinToneOf(m)];
            const n = numbers.get(m.id) ?? 0;
            return (
              <g key={m.id} transform={`translate(${m.x * w} ${m.y * h})`} data-pin={n}>
                <title>{`${n}. ${DAMAGE_LABEL[m.damageType] ?? m.damageType} — ${m.zone ?? VIEW_LABEL[view]} (${MARK_STATUS_LABEL[m.status] ?? m.status})`}</title>
                <circle r={r} fill={tone.fill} stroke={tone.stroke} strokeWidth={1.5} strokeDasharray={tone.dash} vectorEffect="non-scaling-stroke" />
                <text textAnchor="middle" dominantBaseline="central" fontSize={r * 1.1} fontWeight={700} fill={tone.text}>{n}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
