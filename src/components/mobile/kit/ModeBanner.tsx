import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TONE_NOTICE } from './tone';

type BannerTone = 'info' | 'success' | 'warning' | 'danger';

interface ModeBannerProps {
  /** Bold first line; omit for a one-sentence notice. */
  title?: string;
  children?: ReactNode;
  tone?: BannerTone;
  className?: string;
}

const ICON_PATH: Record<BannerTone, string> = {
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  success: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 12l3 3 5-6',
  warning: 'M12 3l10 18H2zM12 10v4M12 17h.01',
  danger: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v5M12 16h.01',
};

/**
 * A screen-level notice — e.g. "Review only" — so a read-only view never
 * looks like working mode (phone v2: tint fill, border, icon, 14px text).
 * Text carries the meaning; colour and icon support it.
 */
export default function ModeBanner({ title, children, tone = 'info', className }: ModeBannerProps) {
  return (
    <div
      role="status"
      className={cn('flex gap-2.5 rounded-mobile-card border px-3.5 py-3 text-mobile-support', TONE_NOTICE[tone], className)}
    >
      <svg aria-hidden className="mt-0.5 size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATH[tone]} />
      </svg>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}
      </div>
    </div>
  );
}
