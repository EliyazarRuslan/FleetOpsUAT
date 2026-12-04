interface PageSkeletonProps {
  /** Screen-reader text, e.g. "Loading customer charges". */
  label: string;
  /** Page-specific placeholder blocks rendered under the header lines. */
  children: React.ReactNode;
}

/**
 * Route-level `loading.tsx` shell: eyebrow / title / caption shimmer lines,
 * then whatever block placeholders the page needs, then an sr-only label.
 * Server-safe (no hooks) so `loading.tsx` files can render it directly.
 */
export default function PageSkeleton({ label, children }: PageSkeletonProps) {
  return (
    <div className="space-y-5 page-container-fluid">
      <div className="space-y-2" aria-hidden>
        <div className="h-3 w-24 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-6 w-64 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-3 w-80 animate-pulse rounded bg-[var(--color-warm-border)]" />
      </div>
      {children}
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** A single card-shaped shimmer block; pass the height via `className`. */
export function SkeletonBlock({ className }: { className: string }) {
  return <div className={`skeleton-block animate-pulse rounded-2xl bg-surface-raised border border-[var(--color-warm-border)] ${className}`} />;
}
