'use client';

import StatStrip from './stat/StatStrip';
import type { StatTone } from './stat/statValue';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'muted';

export interface StatChip {
  label: string;
  value: number;
  tone: ChipTone;
  /** When set (and not loading) the chip renders as a filter button. */
  onClick?: () => void;
  active?: boolean;
}

const CHIP_TONE: Record<ChipTone, StatTone> = {
  neutral: 'neutral',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'neutral',
  violet: 'neutral',
  muted: 'neutral',
};

/**
 * KPI chip strip for the register-style modules (accidents, availability).
 * Thin adapter over StatStrip: chips with `onClick` act as filters.
 */
export default function StatChipGrid({ chips, loading }: { chips: StatChip[]; loading: boolean }) {
  return (
    <StatStrip
      loading={loading}
      items={chips.map((chip) => ({
        label: chip.label,
        value: chip.value,
        tone: CHIP_TONE[chip.tone],
        onClick: loading ? undefined : chip.onClick,
        selected: chip.active,
      }))}
    />
  );
}
