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
 */
export default function MobileHeader({
  title,
  subtitle,
  leading,
  actions,
}: MobileHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      {leading}
      <div className="min-w-0 flex-1">
        <h1 className="crm-heading truncate">{title}</h1>
        {subtitle && (
          <p className="truncate text-xs text-neutral-500">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  );
}
