/** Shared view-model types for the Management Dashboard components. */

export type HeroAccent = 'gold' | 'green' | 'red' | 'neutral';

export interface HeroTile {
  label: string;
  value: string;
  sub?: string;
  /** Movement against the comparison period. Rendered as a coloured chip. */
  delta?: { value: number; suffix?: string; goodWhenUp?: boolean };
  accent?: HeroAccent;
}
