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
      <span aria-hidden>✍︎</span>1 document to sign
    </span>
  );
}
