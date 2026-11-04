'use client';

import { CHART, CHART_TEXT_MIN } from './chart-tokens';
import { CHAR_W, PAD_R, type ColumnLayout } from './columnChartLayout';


interface PeakLabelProps {
  layout: ColumnLayout;
  valueFormat: (value: number) => string;
}

/**
 * Peak label — the only number drawn on the plot. Anchored away from
 * whichever edge it is near so a long money figure can't spill out.
 */
export function PeakLabel({ layout, valueFormat }: PeakLabelProps) {
  const { totals, peakIdx, padL, slotW, W, y } = layout;
  if (totals[peakIdx] <= 0) return null;
  const text = valueFormat(totals[peakIdx]);
  const halfW = (text.length * CHAR_W) / 2;
  const center = padL + peakIdx * slotW + slotW / 2;
  const overflowsRight = center + halfW > W - PAD_R;
  const overflowsLeft = center - halfW < padL;
  return (
    <text
      x={overflowsRight ? W - PAD_R : overflowsLeft ? padL : center}
      y={y(totals[peakIdx]) - 6}
      fontSize={CHART_TEXT_MIN}
      fontWeight={700}
      fill={CHART.charcoal}
      textAnchor={overflowsRight ? 'end' : overflowsLeft ? 'start' : 'middle'}
    >
      {text}
    </text>
  );
}

