'use client';

import { cn } from '@/lib/utils';

type StatusTone =
  | 'emerald'   // success, available, completed
  | 'sky'       // info, in progress
  | 'amber'     // warning, pending, due soon
  | 'orange'    // urgent soon
  | 'red'       // danger, failed, overdue
  | 'indigo'    // primary tag
  | 'violet'    // secondary tag
  | 'neutral';  // default

const TONE_CLASSES: Record<StatusTone, string> = {
  emerald: 'bg-emerald-100 text-emerald-700',
  sky: 'bg-sky-100 text-sky-700',
  amber: 'bg-amber-100 text-amber-700',
  orange: 'bg-orange-100 text-orange-700',
  red: 'bg-red-100 text-red-700',
  indigo: 'bg-indigo-100 text-indigo-700',
  violet: 'bg-violet-100 text-violet-700',
  neutral: 'bg-neutral-100 text-neutral-600',
};

interface StatusBadgeProps {
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children: React.ReactNode;
  className?: string;
}

/** Unified pill system — use everywhere status/type/count shown */
export default function StatusBadge({ tone = 'neutral', size = 'md', children, className }: StatusBadgeProps) {
  const sizeCls = size === 'sm' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]';
  return (
    <span className={cn('inline-block rounded-full font-semibold', TONE_CLASSES[tone], sizeCls, className)}>
      {children}
    </span>
  );
}
