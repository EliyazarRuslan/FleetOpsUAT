'use client';

import { cn } from '@/lib/utils';

export interface StatCardProps {
  /** gbcr style: `title` with icon + color */
  title?: string;
  /** fleetops style: `label` without icon */
  label?: string;
  value: string | number;
  /** gbcr `subtitle` / fleetops `detail` */
  subtitle?: string;
  detail?: string;
  icon?: string;
  color?: 'blue' | 'green' | 'yellow' | 'red' | 'purple' | 'indigo' | 'orange';
  tone?: 'neutral' | 'ready' | 'warning' | 'critical' | 'info';
  trend?: { value: number; label: string };
  onClick?: () => void;
}

const colorMap: Record<string, string> = {
  blue: 'bg-blue-500',
  green: 'bg-emerald-500',
  yellow: 'bg-amber-500',
  red: 'bg-red-500',
  purple: 'bg-violet-500',
  indigo: 'bg-indigo-500',
  orange: 'bg-primary',
};

// Card tones map to the status-token palette for consistency with StatusBadge.
// Uses 50-level tints for large surfaces; StatusBadge uses 100-level for pills.
const TONE_CLASSES: Record<string, string> = {
  neutral: 'border-neutral-100',
  ready: 'border-emerald-200 bg-emerald-50/50',
  warning: 'border-amber-200 bg-amber-50/50',
  critical: 'border-red-200 bg-red-50/50',
  info: 'border-sky-200 bg-sky-50/50',
};

export default function StatCard({
  title,
  label,
  value,
  subtitle,
  detail,
  icon,
  color,
  tone = 'neutral',
  trend,
  onClick,
}: StatCardProps) {
  const heading = title ?? label ?? '';
  const sub = subtitle ?? detail;

  // Rich card (gbcr style) when icon + color present — uses the shared `.card`
  // surface helper, which is already `rounded-xl` per the design token scale.
  if (icon && color) {
    return (
      <div className="card p-5 group relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-400" />
        <div className="flex items-start justify-between mb-3">
          <p className="label-th leading-tight">{heading}</p>
          <div className={`w-9 h-9 ${colorMap[color] ?? 'bg-primary'} rounded-lg flex items-center justify-center opacity-90 group-hover:opacity-100 transition-opacity`}>
            <svg className="w-[18px] h-[18px] text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={icon} />
            </svg>
          </div>
        </div>
        <p className="text-3xl md:text-4xl font-bold text-neutral-900 tracking-tight leading-none">{value}</p>
        {sub && <p className="text-sm font-medium text-neutral-400 mt-2">{sub}</p>}
        {trend && (
          <p className={cn('text-sm font-bold mt-2', trend.value >= 0 ? 'text-emerald-700' : 'text-red-700')}>
            {trend.value >= 0 ? '+' : ''}{trend.value}% {trend.label}
          </p>
        )}
      </div>
    );
  }

  // Simple card (fleetops style) — large surface uses rounded-2xl per token scale.
  const Cls = cn(
    'rounded-2xl border bg-white p-4 sm:p-5 transition-colors',
    TONE_CLASSES[tone],
    onClick && 'cursor-pointer hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
  );

  const body = (
    <>
      <p className="label-eyebrow">{heading}</p>
      <div className="mt-2 flex items-end justify-between gap-2">
        <span className="text-2xl sm:text-3xl font-semibold text-charcoal">{typeof value === 'number' ? value.toLocaleString() : value}</span>
        {sub && <span className="text-right text-xs text-neutral-500 leading-tight">{sub}</span>}
      </div>
    </>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className={cn(Cls, 'text-left w-full')}>{body}</button>
  ) : (
    <div className={Cls}>{body}</div>
  );
}
