'use client';

import { useState } from 'react';
import { SHOT_META } from '../_content/shot-meta';
import type { GuideStep, GuideTourSection } from '../_content/types';
import { guideAnchor, listKeys, markButtonId, markStepId, markStepTextId, scrollToId, shotScope } from '../_lib/anchors';
import { ShotFrame } from './ShotFrame';

export interface TourSectionProps {
  section: GuideTourSection;
  /** Module href, shown in the desktop frame's address bar. */
  href?: string;
  /** Load the screenshot eagerly (first shot on a page, print). */
  eager?: boolean;
  /** Small label above the heading, e.g. "Tour 1 of 3". */
  eyebrow?: string;
  headingLevel?: 2 | 3;
  /** Section anchor; defaults to one derived from the heading. Pages pass a deduped one. */
  id?: string;
  /** Prefix for marker/step ids when several guides share one page (print). */
  idPrefix?: string;
}

interface StepItemProps {
  step: GuideStep;
  index: number;
  scope: string;
  /** Only the first step for a mark carries the ids a marker scrolls to and is described by. */
  anchor: boolean;
  active: boolean;
  onFocusMark(n: number | null): void;
  onHoverMark(n: number | null): void;
}

function StepItem({ step, index, scope, anchor, active, onFocusMark, onHoverMark }: StepItemProps) {
  const { mark } = step;
  const hasMark = mark !== undefined;
  return (
    <li
      id={hasMark && anchor ? markStepId(scope, mark) : undefined}
      className="ug-step"
      data-active={active ? 'true' : 'false'}
      data-marked={hasMark ? 'true' : 'false'}
      onMouseEnter={hasMark ? () => onHoverMark(mark) : undefined}
      onMouseLeave={hasMark ? () => onHoverMark(null) : undefined}
    >
      <span className="ug-step-ord" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <span className="ug-step-pin">
        {hasMark ? (
          <button
            type="button"
            className="ug-step-num"
            aria-label={`Show marker ${mark} on the screenshot`}
            onFocus={() => onFocusMark(mark)}
            onBlur={() => onFocusMark(null)}
            onClick={() => {
              onFocusMark(mark);
              scrollToId(markButtonId(scope, mark), 'nearest');
            }}
          >
            {mark}
          </button>
        ) : null}
      </span>
      <p id={hasMark && anchor ? markStepTextId(scope, mark) : undefined} className="ug-step-text">
        {step.text}
        {step.button ? (
          <>
            {' '}
            <span className="guide-chip ug-chip">{step.button}</span>
          </>
        ) : null}
      </p>
    </li>
  );
}

/**
 * One tour stop: an annotated screenshot and its steps, lit up together on hover or focus.
 * Steps keep their written order (01, 02…); a gold pin shows which marker a step points at.
 */
export function TourSection({ section, href, eager = false, eyebrow, headingLevel = 2, id, idPrefix = '' }: TourSectionProps) {
  // Hover and keyboard focus are tracked apart, so leaving with the mouse never clears a focused highlight.
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const active = hovered ?? focused;
  const { shot } = section;
  const sectionId = id ?? `${idPrefix}${guideAnchor('tour', section.heading)}`;
  const scope = shotScope(shot.id, idPrefix);
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const stepKeys = listKeys(section.steps.map((s) => s.text));
  const linkedMarks = section.steps.flatMap((s) => (s.mark === undefined ? [] : [s.mark]));
  const isFirstForMark = (step: GuideStep, i: number) =>
    step.mark !== undefined && section.steps.findIndex((s) => s.mark === step.mark) === i;

  return (
    <section id={sectionId} className="ug-tour" data-kind={shot.kind} aria-labelledby={`${sectionId}-h`}>
      {eyebrow ? <p className="ug-kicker">{eyebrow}</p> : null}
      <Heading id={`${sectionId}-h`} className="ug-h2 ug-display">{section.heading}</Heading>
      <div className="ug-tour-body">
        <ShotFrame
          shot={shot}
          meta={SHOT_META[shot.id]}
          active={active}
          onMarkHover={setHovered}
          onMarkFocus={setFocused}
          href={href}
          eager={eager}
          idPrefix={idPrefix}
          linkedMarks={linkedMarks}
        />
        <ol className="ug-steps">
          {section.steps.map((step, i) => (
            <StepItem
              key={stepKeys[i]}
              step={step}
              index={i}
              scope={scope}
              anchor={isFirstForMark(step, i)}
              active={step.mark !== undefined && active === step.mark}
              onFocusMark={setFocused}
              onHoverMark={setHovered}
            />
          ))}
        </ol>
      </div>
    </section>
  );
}
