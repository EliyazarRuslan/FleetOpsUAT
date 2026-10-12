'use client';

import { CHART } from '@/components/charts';

interface Props {
  values: number[];
  label: string;
  width?: number;
  height?: number;
  color?: string;
}

/** 30-point inline trend — small enough to live inside a table cell. */
export default function Sparkline({ values, label, width = 96, height = 24, color = CHART.primary }: Props) {
  if (values.length < 2) return <span className="text-xs text-neutral-500">—</span>;

  const max = Math.max(...values, 1);
  const step = width / (values.length - 1);
  const y = (value: number) => height - 2 - (value / max) * (height - 4);
  const line = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${(index * step).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const last = values[values.length - 1];
  const summary = `${label}: last value ${last}, peak ${max}, total ${values.reduce((sum, value) => sum + value, 0)}`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary} className="overflow-visible">
      <title>{summary}</title>
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={width} cy={y(last)} r={2} fill={color} />
    </svg>
  );
}
