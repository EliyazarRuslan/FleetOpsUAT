'use client';

import { forwardRef, type PointerEventHandler } from 'react';
import type { DiagramZone } from '@/lib/vehicleCondition/diagrams';
import { placementTransform, type SheetLayout, type SheetPlacement } from '@/lib/vehicleCondition/diagrams/sheet';
import type { DiagramView } from '@/lib/vehicleCondition/types';
import type { Box } from './viewport';
import { CspSvg } from '@/components/security/Csp';

interface DiagramSvgProps {
  /** The views on this drawing and where each sits. */
  layout: SheetLayout;
  /** Visible window in sheet units (zoom / pan). */
  box: Box;
  /** Zone to wash gold — where the selected mark sits. */
  highlight?: { view: DiagramView; zoneId: string } | null;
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
 * One registry view in its place on the sheet, drawn like a workshop drawing:
 * the body outline filled white (`paths[0]`), detail strokes in slate, and the
 * tap zones as invisible polygons (they only show as a wash under the selection).
 */
function PlacedView({ placement, highlightZoneId }: { placement: SheetPlacement; highlightZoneId: string | null }) {
  const { def } = placement;
  const { w, h } = def.viewBox;
  const [outline, ...details] = def.paths;
  return (
    <g data-view={def.view} transform={placementTransform(placement)}>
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
    </g>
  );
}

/**
 * The drawing sheet: every view of the layout at once. The viewBox is the
 * zoom window, so the drawing stays crisp when the CCR pinches in.
 */
const DiagramSvg = forwardRef<SVGSVGElement, DiagramSvgProps>(function DiagramSvg(
  { layout, box, highlight, label, interactive, touchAction, ...handlers },
  ref,
) {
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
      {/* Hit area for the whole sheet, so a tap beside a body still lands. */}
      <rect x={0} y={0} width={layout.w} height={layout.h} fill="transparent" />
      {layout.placements.map((placement) => (
        <PlacedView
          key={placement.view}
          placement={placement}
          highlightZoneId={highlight?.view === placement.view ? highlight.zoneId : null}
        />
      ))}
    </CspSvg>
  );
});

export default DiagramSvg;
