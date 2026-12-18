import { cn } from '@/lib/utils';

/**
 * "1 document to sign": the rental agreement awaits the customer's signature
 * on this visit. A secondary tag beside the card's one primary signal.
 */
export default function DocumentToSignTag({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex min-h-6 w-fit shrink-0 items-center gap-1 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-0.5 text-mobile-label font-semibold text-[var(--status-warning-fg)]',
        className,
      )}
    >
      {/* Monochrome pen (an emoji would turn colour on older iOS). */}
      <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
      1 document to sign
    </span>
  );
}
