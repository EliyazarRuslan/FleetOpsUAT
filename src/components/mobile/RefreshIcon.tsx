import { cn } from '@/lib/utils';

/**
 * Refresh-arrows icon for MobileHeaderAction buttons. Spins while a refetch is
 * in flight; the arrows stay visible when idle so the affordance never
 * disappears. Shared by every mobile page header — was copy-pasted per page.
 */
export default function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={cn('size-5', spinning && 'animate-spin')}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}
