'use client';

interface DashPanelProps {
  /** Quiet caption rendered above the content. */
  title?: string;
  /** Trailing note appended to the caption after a middot. */
  hint?: string;
  /** Id stamped on the caption so the section is labelled by it. */
  titleId?: string;
  /** Trailing control on the caption row (sort toggle, legend, …). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * The card shell every Management Dashboard cluster lives in. `.card` resolves
 * through tokens, so the `[data-kiosk]` TV wrapper inverts it without a variant.
 */
export default function DashPanel({ title, hint, titleId, actions, className = '', children }: DashPanelProps) {
  return (
    <section className={`card p-5 ${className}`} aria-labelledby={title ? titleId : undefined}>
      {(title || actions) && (
        <div className="mb-3 flex items-start justify-between gap-3">
          {title ? <PanelCaption id={titleId} title={title} note={hint} /> : <span />}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Quiet title above a chart, with an optional trailing note. */
export function PanelCaption({ id, title, note }: { id?: string; title: string; note?: string }) {
  return (
    <p id={id} className="text-sm font-semibold text-charcoal">
      {title}
      {note && <span className="ml-1 font-normal text-neutral-500"> · {note}</span>}
    </p>
  );
}
