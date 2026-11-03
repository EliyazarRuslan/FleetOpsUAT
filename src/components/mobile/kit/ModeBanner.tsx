import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type BannerTone = 'info' | 'success' | 'warning';

const TONE_CLASS: Record<BannerTone, string> = {
  info: 'chip-info',
  success: 'chip-success',
  warning: 'border border-amber-200 bg-amber-50 text-amber-900',
};

interface ModeBannerProps {
  title: string;
  children?: ReactNode;
  tone?: BannerTone;
  className?: string;
}

/**
 * A screen-level mode notice — e.g. "Review only" — so a read-only view
 * never looks like working mode. Text carries the meaning; colour supports it.
 */
export default function ModeBanner({ title, children, tone = 'info', className }: ModeBannerProps) {
  return (
    <div role="status" className={cn('rounded-lg px-4 py-3', TONE_CLASS[tone], className)}>
      <p className="text-mobile-body font-semibold">{title}</p>
      {children && <div className="mt-0.5 text-mobile-support">{children}</div>}
    </div>
  );
}
