'use client';

import { cn } from '@/lib/utils';

/* ---- Status-based rendering (gbcr style) ---- */
const statusConfig: Record<string, { bg: string; text: string; dot: string }> = {
  'HIRED OUT': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
  'NOT READY': { bg: 'bg-red-50', text: 'text-red-800', dot: 'bg-red-600' },
  'IDLE': { bg: 'bg-amber-50', text: 'text-amber-800', dot: 'bg-amber-600' },
  'BOOKED': { bg: 'bg-blue-50', text: 'text-blue-800', dot: 'bg-blue-600' },
  'IN SERVICE': { bg: 'bg-violet-50', text: 'text-violet-800', dot: 'bg-violet-600' },
  'DECOMMISSIONED': { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' },
  'ACTIVE': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
  'PENDING': { bg: 'bg-amber-50', text: 'text-amber-800', dot: 'bg-amber-600' },
  'CONFIRMED': { bg: 'bg-blue-50', text: 'text-blue-800', dot: 'bg-blue-600' },
  'COMPLETED': { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' },
  'CANCELLED': { bg: 'bg-red-50', text: 'text-red-800', dot: 'bg-red-600' },
  'REPORTED': { bg: 'bg-amber-50', text: 'text-amber-800', dot: 'bg-amber-600' },
  'ASSIGNED': { bg: 'bg-blue-50', text: 'text-blue-800', dot: 'bg-blue-600' },
  'EN ROUTE': { bg: 'bg-indigo-50', text: 'text-indigo-800', dot: 'bg-indigo-600' },
  'ON SITE': { bg: 'bg-violet-50', text: 'text-violet-800', dot: 'bg-violet-600' },
  'RESOLVED': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
  'DRAFT': { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' },
  'SENT': { bg: 'bg-blue-50', text: 'text-blue-800', dot: 'bg-blue-600' },
  'APPROVED': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
  'REJECTED': { bg: 'bg-red-50', text: 'text-red-800', dot: 'bg-red-600' },
  'EXPIRED': { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' },
  'PENDING_CCE': { bg: 'bg-amber-50', text: 'text-amber-800', dot: 'bg-amber-600' },
  'PAID': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
  'REDEEMED': { bg: 'bg-emerald-50', text: 'text-emerald-800', dot: 'bg-emerald-600' },
};
const defaultConfig = { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' };

/* ---- Tone-based rendering (fleetops style) ---- */
type StatusTone = 'emerald' | 'sky' | 'amber' | 'orange' | 'red' | 'indigo' | 'violet' | 'neutral';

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

export interface StatusBadgeProps {
  /** gbcr mode — auto-renders status string with dot + color */
  status?: string;
  /** fleetops mode — explicit color tone with custom children */
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({ status, tone = 'neutral', size = 'md', children, className }: StatusBadgeProps) {
  // gbcr auto-status mode
  if (status != null) {
    const config = statusConfig[status] ?? defaultConfig;
    return (
      <span className={cn(
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider',
        config.bg, config.text, className,
      )}>
        <span className={cn('w-2 h-2 rounded-full', config.dot, (status === 'ACTIVE' || status === 'HIRED OUT') && 'pulse-dot')} />
        {status}
      </span>
    );
  }

  // fleetops tone + children mode
  const sizeCls = size === 'sm' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]';
  return (
    <span className={cn('inline-block rounded-full font-semibold', TONE_CLASSES[tone], sizeCls, className)}>
      {children}
    </span>
  );
}
