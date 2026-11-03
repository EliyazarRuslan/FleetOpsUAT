import type { ReactNode } from 'react';
import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import { formatCheckedAt } from '@/lib/mobile/format';

export interface EmptySecondary {
  label: string;
  /** Route to open, or… */
  href?: string;
  /** …an in-page action (e.g. switch tab). */
  onClick?: () => void;
}

interface MobileEmptyStateProps {
  title: string;
  description?: string;
  tone?: 'neutral' | 'success' | 'error';
  /** When the list was last confirmed with the server (ms). Omitted → no claim. */
  checkedAt?: number | null;
  /** Primary control, usually Refresh / Try again. */
  action?: ReactNode;
  secondary?: EmptySecondary | null;
}

const SECONDARY_CLASS =
  'interactive inline-flex min-h-11 items-center px-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline';

function Secondary({ secondary }: { secondary: EmptySecondary }) {
  if (secondary.href) {
    return (
      <Link href={secondary.href} className={SECONDARY_CLASS}>
        {secondary.label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={secondary.onClick} className={SECONDARY_CLASS}>
      {secondary.label}
    </button>
  );
}

/**
 * Empty / error state for mobile lists: an honest title, when the list was
 * last checked, a primary action and one useful secondary destination.
 * Callers pick copy from their own pure state helper — this component never
 * decides whether "nothing to do" is true.
 */
export default function MobileEmptyState({
  title,
  description,
  tone = 'neutral',
  checkedAt,
  action,
  secondary,
}: MobileEmptyStateProps) {
  const checked = formatCheckedAt(checkedAt);
  return (
    <div className="flex flex-col items-center px-4 py-8">
      <EmptyState
        tone={tone}
        title={title}
        className="w-full"
        description={
          <>
            {description && <span className="block text-mobile-support">{description}</span>}
            {checked && <span className="mt-1 block text-mobile-label text-neutral-500">{checked}</span>}
          </>
        }
        action={
          (action || secondary) && (
            <div className="flex flex-col items-center gap-1">
              {action}
              {secondary && <Secondary secondary={secondary} />}
            </div>
          )
        }
      />
    </div>
  );
}
