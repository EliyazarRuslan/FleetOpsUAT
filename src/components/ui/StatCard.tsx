'use client';

import { cn } from '@/lib/utils';

interface StatCardProps {
  label: string;
  value: string | number;
  detail?: string;
  tone?: 'neutral' | 'ready' | 'warning' | 'critical' | 'info';
  onClick?: () => void;
}

const TONE_CLASSES: Record<string, string> = {
  neutral: 'border-neutral-100',
  ready: 'border-emerald-200 bg-emerald-50/50',
  warning: 'border-amber-200 bg-amber-50/50',
  critical: 'border-red-200 bg-red-50/50',
  info: 'border-sky-200 bg-sky-50/50',
};

/** Unified metric card — replaces per-page StatCard variants */
export default function StatCard({ label, value, detail, tone = 'neutral', onClick }: StatCardProps) {
  const Cls = cn(
    'rounded-xl border bg-white p-4 sm:p-5 transition-colors',
    TONE_CLASSES[tone],
    onClick && 'cursor-pointer hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal',
  );

  const body = (
    <>
      <p className="label-eyebrow">{label}</p>
      <div className="mt-2 flex items-end justify-between gap-2">
        <span className="text-2xl sm:text-3xl font-semibold text-charcoal">{typeof value === 'number' ? value.toLocaleString() : value}</span>
        {detail && <span className="text-right text-[11px] text-neutral-500 leading-tight">{detail}</span>}
      </div>
    </>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className={cn(Cls, 'text-left w-full')}>{body}</button>
  ) : (
    <div className={Cls}>{body}</div>
  );
}
