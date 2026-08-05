'use client';

interface PanelProps {
  /** Quiet caption rendered above the content. */
  title?: string;
  /** Trailing note appended to the caption after a middot. */
  hint?: string;
  /** Id stamped on the caption so the section is labelled by it. */
  titleId?: string;
  /** Charcoal band variant — used where a panel is deliberately inverted. */
  tone?: 'light' | 'dark';
  className?: string;
  children: React.ReactNode;
}

/**
 * The warm card shell every dashboard chart cluster lives in. One copy shared by
 * AdminDashboard / TrafficRecoveryDashboard / ManagementDashboard / WorkshopDashboard
 * so padding, border, and radius can't drift per surface.
 *
 * `.card` is unlayered CSS and therefore beats Tailwind background utilities, so
 * the inverted variant is expressed as `tone="dark"` rather than a bg-* override.
 */
export default function Panel({ title, hint, titleId, tone = 'light', className = '', children }: PanelProps) {
  const shell =
    tone === 'dark'
      ? 'rounded-[var(--radius-lg)] border border-[var(--color-charcoal)] bg-charcoal p-4 text-white'
      : 'card p-4';

  return (
    <section className={`${shell} ${className}`} aria-labelledby={title ? titleId : undefined}>
      {title && <PanelCaption id={titleId} title={title} note={hint} tone={tone} />}
      {children}
    </section>
  );
}

/** Quiet title above a chart, with an optional trailing note. */
export function PanelCaption({
  id,
  title,
  note,
  tone = 'light',
}: {
  id?: string;
  title: string;
  note?: string;
  tone?: 'light' | 'dark';
}) {
  return (
    <p id={id} className={`mb-3 text-xs font-semibold ${tone === 'dark' ? 'text-white' : 'text-charcoal'}`}>
      {title}
      {note && (
        <span className={`ml-1 font-normal ${tone === 'dark' ? 'text-white/50' : 'text-neutral-400'}`}>
          · {note}
        </span>
      )}
    </p>
  );
}
