'use client';

import { forwardRef, type PointerEventHandler } from 'react';
import type { DiagramViewDef, DiagramZone } from '@/lib/vehicleCondition/diagrams';
import type { Box } from './viewport';
import { CspSvg } from '@/components/security/Csp';

interface DiagramSvgProps {
  def: DiagramViewDef;
  /** Visible window in viewBox units (zoom / pan). */
  box: Box;
  /** Zone to wash gold — where the selected mark sits. */
  highlightZoneId?: string | null;
  label: string;
  interactive: boolean;
  touchAction: 'none' | 'pan-y';
  onPointerDown?: PointerEventHandler<SVGSVGElement>;
  onPointerMove?: PointerEventHandler<SVGSVGElement>;
  onPointerUp?: PointerEventHandler<SVGSVGElement>;
  onPointerCancel?: PointerEventHandler<SVGSVGElement>;
}

const pointsOf = (zone: DiagramZone, w: number, h: number) =>
  zone.polygon.map(([x, y]) => `${(x * w).toFixed(1)},${(y * h).toFixed(1)}`).join(' ');

/**
 * One registry view drawn like a workshop drawing: the body
 * outline filled white (`paths[0]`), detail strokes in slate, and the tap
 * zones as invisible polygons (they only show as a wash under the selection).
 * The viewBox is the zoom window, so the drawing stays crisp at 3×.
 */
const DiagramSvg = forwardRef<SVGSVGElement, DiagramSvgProps>(function DiagramSvg(
  { def, box, highlightZoneId, label, interactive, touchAction, ...handlers },
  ref,
) {
  const { w, h } = def.viewBox;
  const [outline, ...details] = def.paths;
  return (
    <CspSvg
      ref={ref}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full select-none"
      style={{ touchAction, cursor: interactive ? 'crosshair' : 'default' }}
      {...(interactive ? handlers : {})}
    >
      {/* Hit area for the whole sheet, so a tap beside the body still lands. */}
      <rect x={0} y={0} width={w} height={h} fill="transparent" />
      <path
        d={outline}
        fill="var(--color-surface-raised)"
        stroke="var(--color-charcoal)"
        strokeWidth={2}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {def.zones.map((z) => (
        <polygon
          key={z.id}
          data-zone={z.id}
          points={pointsOf(z, w, h)}
          fill={z.id === highlightZoneId ? 'var(--color-primary)' : 'transparent'}
          fillOpacity={z.id === highlightZoneId ? 0.16 : 0}
          className="transition-[fill-opacity] duration-200 motion-reduce:transition-none"
        />
      ))}
      <g fill="none" stroke="var(--color-neutral-600)" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
        {[...new Set(details)].map((d) => (
          <path key={d} d={d} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </CspSvg>
  );
});

export default DiagramSvg;
