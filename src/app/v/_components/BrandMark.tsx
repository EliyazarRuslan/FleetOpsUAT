import { TENANT } from '@/lib/tenant';
import { cn } from '@/lib/utils';

interface BrandMarkProps {
  className?: string;
  /** Phones: keep only the GBCR block (the words stay for screen readers). */
  compact?: boolean;
}

/** GBCR mark: the tenant code in a gold-ruled block, then the surface name. */
export default function BrandMark({ className, compact = false }: BrandMarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <span
        aria-hidden
        className="inline-flex h-8 items-center border border-primary px-2 font-display text-mobile-support font-semibold tracking-label text-primary"
      >
        {TENANT.code}
      </span>
      <span className={cn('flex-col leading-none', compact ? 'sr-only sm:not-sr-only sm:flex' : 'flex')}>
        <span className="sr-only">{TENANT.code} </span>
        <span className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary">
          Vendor portal
        </span>
        <span className="mt-1 hidden text-mobile-label text-neutral-300 sm:block">{TENANT.tradingName}</span>
      </span>
    </span>
  );
}
