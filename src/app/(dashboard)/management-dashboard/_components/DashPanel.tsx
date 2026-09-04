'use client';

interface DashPanelProps {
  /** Quiet caption rendered above the content. */
  title?: string;
  /** Trailing note appended to the caption after a middot. */
  hint?: string;
  /** Id stamped on the caption so the section is labelled by it. */
  titleId?: string;
  /** Charcoal band variant — the hero row and the TV header use it. */
  tone?: 'light' | 'dark';
  /** Trailing control on the caption row (sort toggle, legend, …). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * The warm card shell every Management Dashboard cluster lives in — a local
 * copy of the retired `dashboards/_components/Panel.tsx` so this page owns its
 * own shell.
 *
 * `.card` is unlayered CSS and therefore beats Tailwind background utilities,
 * so the inverted variant is `tone="dark"` rather than a `bg-*` override. Both
 * tones survive the `[data-kiosk]` wrapper because they resolve through tokens.
 */
export default function DashPanel({ title, hint, titleId, tone = 'light', actions, className = '', children }: DashPanelProps) {
  const shell = tone === 'dark'
    ? 'rounded-lg border border-[var(--color-charcoal)] bg-charcoal p-5 text-white'
    : 'card p-5';

  return (
    <section className={`${shell} ${className}`} aria-labelledby={title ? titleId : undefined}>
      {(title || actions) && (
        <div className="mb-3 flex items-start justify-between gap-3">
          {title ? <PanelCaption id={titleId} title={title} note={hint} tone={tone} /> : <span />}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Quiet title above a chart, with an optional trailing note. */
export function PanelCaption({ id, title, note, tone = 'light' }: {
  id?: string;
  title: string;
  note?: string;
  tone?: 'light' | 'dark';
}) {
  return (
    <p id={id} className={`text-xs font-semibold ${tone === 'dark' ? 'text-white' : 'text-charcoal'}`}>
      {title}
      {note && <span className={`ml-1 font-normal ${tone === 'dark' ? 'text-white/50' : 'text-neutral-400'}`}> · {note}</span>}
    </p>
  );
}
