import { cn } from '@/lib/utils';

interface EarlyJobTagProps {
  amount: number;
  /** Depart cutoff, e.g. "08:30". */
  cutoff: string;
  className?: string;
}

/**
 * "$25 Early Job — depart before 08:30": a secondary tag, never the card's
 * one primary signal. Shown while the Early Job is scheduled and undeparted.
 */
export default function EarlyJobTag({ amount, cutoff, className }: EarlyJobTagProps) {
  return (
    <span
      className={cn(
        'inline-flex min-h-6 w-fit shrink-0 items-center rounded-full bg-[var(--color-primary-100)] px-2.5 py-0.5 text-mobile-label font-medium text-[var(--color-primary-accessible)]',
        className,
      )}
    >
      ${amount} Early Job — depart before {cutoff}
    </span>
  );
}
