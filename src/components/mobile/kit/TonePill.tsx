import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TONE_DOT, TONE_TINT, type MobileTone } from './tone';

interface TonePillProps {
  tone: MobileTone;
  children: ReactNode;
  /** Leading dot, e.g. the connection pill in the top bar. */
  dot?: boolean;
  className?: string;
}

/** Rounded tint pill (24px, 12px medium text) — phone v2 status chips. */
export default function TonePill({ tone, children, dot = false, className }: TonePillProps) {
  return (
    <span
      className={cn(
        'inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-mobile-label font-medium',
        TONE_TINT[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', TONE_DOT[tone])} />}
      {children}
    </span>
  );
}
