'use client';

import { cn } from '@/lib/utils';

/* ---- Status → color config (exported for reuse) ---- */
export const statusConfig: Record<string, { bg: string; text: string; dot: string }> = {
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

export const defaultStatusConfig = { bg: 'bg-neutral-100', text: 'text-neutral-600', dot: 'bg-neutral-500' };

/* ---- Tone-based rendering (fleetops style) ---- */
export type StatusTone = 'emerald' | 'sky' | 'amber' | 'orange' | 'red' | 'indigo' | 'violet' | 'neutral';

export const TONE_CLASSES: Record<StatusTone, string> = {
  emerald: 'bg-emerald-100 text-emerald-700',
  sky: 'bg-sky-100 text-sky-700',
  amber: 'bg-amber-100 text-amber-700',
  orange: 'bg-orange-100 text-orange-700',
  red: 'bg-red-100 text-red-700',
  indigo: 'bg-indigo-100 text-indigo-700',
  violet: 'bg-violet-100 text-violet-700',
  neutral: 'bg-neutral-100 text-neutral-600',
};

/* ---- Pulsing statuses ---- */
const PULSING_STATUSES = new Set(['ACTIVE', 'HIRED OUT']);

/* ---- Size config ---- */
const STATUS_SIZE_CLS: Record<'sm' | 'md', { badge: string; dot: string }> = {
  sm: { badge: 'px-2 py-1 text-xs', dot: 'w-1.5 h-1.5' },
  md: { badge: 'px-3 py-1.5 text-xs', dot: 'w-2 h-2' },
};

const TONE_SIZE_CLS: Record<'sm' | 'md', string> = {
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-2.5 py-0.5 text-xs',
};

export interface StatusBadgeProps {
  /** gbcr mode -- auto-renders status string with dot + color */
  status?: string;
  /** fleetops mode -- explicit color tone with custom children */
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({ status, tone = 'neutral', size = 'md', children, className }: StatusBadgeProps) {
  // gbcr auto-status mode
  if (status != null) {
    const config = statusConfig[status] ?? defaultStatusConfig;
    const sz = STATUS_SIZE_CLS[size];
    return (
      <span className={cn(
        'inline-flex items-center gap-2 rounded-lg font-bold uppercase tracking-wider',
        sz.badge, config.bg, config.text, className,
      )}>
        <span className={cn('rounded-full', sz.dot, config.dot, PULSING_STATUSES.has(status) && 'pulse-dot')} />
        {status}
      </span>
    );
  }

  // fleetops tone + children mode
  return (
    <span className={cn('inline-block rounded-full font-semibold', TONE_CLASSES[tone], TONE_SIZE_CLS[size], className)}>
      {children}
    </span>
  );
}
