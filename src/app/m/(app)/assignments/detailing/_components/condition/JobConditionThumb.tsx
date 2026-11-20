'use client';

import { CspDiv, CspSpan } from '@/components/security/Csp';
import { cn } from '@/lib/utils';
import { getDiagram } from '@/lib/vehicleCondition/diagrams';
import { exteriorSheet, viewToSheet } from '@/lib/vehicleCondition/diagrams/sheet';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import DiagramSvg from '@/app/m/(app)/voucher-forms/_components/condition/DiagramSvg';
import { PIN_TONE_CLASS, pinTone } from '@/app/m/(app)/voucher-forms/_components/condition/markModel';
import type { DrawnMark } from './jobConditionView';

interface JobConditionThumbProps {
  /** The stage's vehicle outline; null = not known yet — nothing is drawn. */
  diagramType: DiagramType | null;
  marks: readonly DrawnMark[];
}

/**
 * A small, read-only drawing of the selected stage's vehicle — the exterior
 * sheet the marking card draws — with one dot per exterior mark, in the pin's
 * tone. Decoration: the chip already says how many marks there are.
 */
export default function JobConditionThumb({ diagramType, marks }: JobConditionThumbProps) {
  if (!diagramType) return null;
  const layout = exteriorSheet(getDiagram(diagramType));
  return (
    <div aria-hidden className="flex justify-center rounded-md border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] py-2">
      <CspDiv className="relative h-40" style={{ aspectRatio: `${layout.w / layout.h}` }}>
        <DiagramSvg layout={layout} box={{ x: 0, y: 0, w: layout.w, h: layout.h }} label="" interactive={false} touchAction="pan-y" />
        {marks.map((mark) => {
          // Interior marks have no place on the exterior sheet.
          const at = viewToSheet(layout, mark);
          if (!at) return null;
          const tone = pinTone(mark);
          return (
            <CspSpan
              key={mark.id}
              data-mark-dot={tone}
              className={cn('absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border', PIN_TONE_CLASS[tone])}
              style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
            />
          );
        })}
      </CspDiv>
    </div>
  );
}
