'use client';

interface MobileHeaderProps {
  title: string;
  subtitle?: string;
  /** Optional leading control (e.g. a back button). */
  leading?: React.ReactNode;
  /** Optional trailing controls (e.g. refresh / logout). */
  actions?: React.ReactNode;
}

/**
 * Sticky top bar for mobile screens. Charcoal title on the cream surface,
 * with optional leading/trailing slots.
 *
 * Grid layout: the title shares the first row with the actions, while the
 * subtitle runs on its own row underneath (spanning under the actions) and
 * wraps instead of truncating — the header actions never squeeze operational
 * text into an ellipsis on a 320px phone.
 */
export default function MobileHeader({
  title,
  subtitle,
  leading,
  actions,
}: MobileHeaderProps) {
  return (
    <header className="sticky top-0 z-30 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center border-b border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      {leading && <div className="col-start-1 row-start-1 mr-3 flex">{leading}</div>}
      <h1 className="crm-heading col-start-2 row-start-1 truncate">{title}</h1>
      {actions && (
        <div className="col-start-3 row-start-1 ml-3 flex shrink-0 items-center gap-1">{actions}</div>
      )}
      {subtitle && (
        <p className="col-span-2 col-start-2 row-start-2 break-words text-mobile-support text-neutral-600">
          {subtitle}
        </p>
      )}
    </header>
  );
}
