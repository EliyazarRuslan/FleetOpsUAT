'use client';

import Image from 'next/image';
import type { GuideShot, ShotMeta } from '../_content/types';
import { markButtonId, markStepId, markStepTextId, scrollToId, shotScope } from '../_lib/anchors';

export interface ShotFrameProps {
  shot: GuideShot;
  meta: ShotMeta | undefined;
  /** Mark number lit up by a hovered step, or null. */
  active: number | null;
  onMarkHover(n: number | null): void;
  /** Module href shown in the fake address bar of a desktop frame. */
  href?: string;
  /** First shot on a page (or print): load eagerly. */
  eager?: boolean;
  /** Keyboard focus on a marker; kept apart from hover so a mouse-leave cannot clear it. Defaults to onMarkHover. */
  onMarkFocus?(n: number | null): void;
  /** Page prefix for marker/step ids when one page shows many guides (print). */
  idPrefix?: string;
  /** Marks that have a step to scroll to and be described by. Default: every mark. */
  linkedMarks?: readonly number[];
}

function ChromeBar({ href }: { href?: string }) {
  const path = href ? href.replace(/^\/+/, '') : '';
  return (
    <div className="ug-chrome" aria-hidden="true">
      <span className="ug-chrome-dots"><i /><i /><i /></span>
      <span className="ug-chrome-url">
        <svg viewBox="0 0 16 16" className="ug-chrome-lock" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
        fleetops{path ? <span className="ug-chrome-path">/{path}</span> : null}
      </span>
    </div>
  );
}

function Placeholder({ kind }: { kind: GuideShot['kind'] }) {
  return (
    <div className="ug-canvas ug-placeholder" data-kind={kind}>
      <span className="ug-placeholder-inner">
        <svg viewBox="0 0 24 24" className="ug-placeholder-icon" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m21 16-5-5-8 8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ug-placeholder-text">Screenshot coming soon</span>
      </span>
    </div>
  );
}

interface MarkersProps {
  shot: GuideShot;
  meta: ShotMeta;
  active: number | null;
  scope: string;
  linked(n: number): boolean;
  onMarkHover(n: number | null): void;
  onMarkFocus(n: number | null): void;
}

function Markers({ shot, meta, active, scope, linked, onMarkHover, onMarkFocus }: MarkersProps) {
  return (
    <>
      {shot.marks.map((mark) => {
        const point = meta.points[mark.n];
        if (!point) return null;
        const hasStep = linked(mark.n);
        return (
          <button
            key={mark.n}
            id={markButtonId(scope, mark.n)}
            type="button"
            className="ug-marker"
            data-mark={mark.n}
            data-active={active === mark.n ? 'true' : 'false'}
            aria-label={`${mark.n}: ${mark.label}`}
            aria-describedby={hasStep ? markStepTextId(scope, mark.n) : undefined}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
            onMouseEnter={() => onMarkHover(mark.n)}
            onMouseLeave={() => onMarkHover(null)}
            onFocus={() => onMarkFocus(mark.n)}
            onBlur={() => onMarkFocus(null)}
            onClick={() => {
              onMarkFocus(mark.n);
              if (hasStep) scrollToId(markStepId(scope, mark.n));
            }}
          >
            <span aria-hidden="true">{mark.n}</span>
          </button>
        );
      })}
    </>
  );
}

/** A screenshot in a browser or phone frame, with numbered gold markers linked to the steps. */
export function ShotFrame({
  shot, meta, active, onMarkHover, onMarkFocus = onMarkHover, href, eager = false, idPrefix = '', linkedMarks,
}: ShotFrameProps) {
  const caption = meta ? shot.caption : shot.caption ?? shot.alt;
  const linked = (n: number) => !linkedMarks || linkedMarks.includes(n);
  return (
    <figure className="ug-shot" data-kind={shot.kind}>
      <div className="ug-frame">
        {shot.kind === 'desktop' ? <ChromeBar href={href} /> : <span className="ug-device-notch" aria-hidden="true" />}
        {meta ? (
          <div className="ug-canvas" style={{ aspectRatio: `${meta.width} / ${meta.height}` }}>
            <Image
              src={`/guide/shots/${shot.id}.webp`}
              alt={shot.alt}
              width={meta.width}
              height={meta.height}
              loading={eager ? 'eager' : 'lazy'}
              fetchPriority={eager ? 'high' : undefined}
              className="ug-canvas-img"
              // The proxy gates /guide/** behind the session cookie, which the server-side
              // optimizer does not send. Shots are already sized and compressed WebP.
              unoptimized
            />
            <Markers
              shot={shot}
              meta={meta}
              active={active}
              scope={shotScope(shot.id, idPrefix)}
              linked={linked}
              onMarkHover={onMarkHover}
              onMarkFocus={onMarkFocus}
            />
          </div>
        ) : (
          <Placeholder kind={shot.kind} />
        )}
      </div>
      {caption ? <figcaption className="ug-shot-caption">{caption}</figcaption> : null}
    </figure>
  );
}
