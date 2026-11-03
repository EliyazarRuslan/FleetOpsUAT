import { s, type ReplacementVehicle } from './poolTypes';

/** Optional lg-table columns: shown only when at least one row has a value. */
export interface PoolOptionalColumns {
  allocation: boolean;
  carPark: boolean;
}

/** Width tiers reached by the current viewport (see POOL_COL_VISIBILITY). */
export interface PoolWidthTier {
  xl: boolean;
  remarks: boolean;
  ord: boolean;
  wide: boolean;
}

/**
 * Width tiers for the lg table so it fits its card without sideways scroll
 * (card is ~730px at a 1024px viewport, ~990px at 1280px, ~1140px at 1440px).
 * Always visible: Vehicle, Status, Date out, Ready to return, Replacement for.
 * Below xl, Make & model stacks under the plate and Days out under Date out.
 * Everything hidden here is still in the expanded row.
 * Each class string and its media query must name the same width.
 */
export const POOL_COL_VISIBILITY = {
  /** Make & model · Days out as their own columns — from 1280px (xl). */
  xl: 'hidden xl:table-cell',
  /** The stacked copies of those values, shown only below xl. */
  belowXl: 'xl:hidden',
  /** Remarks — from 1400px (editable in the expanded row below that). */
  remarks: 'hidden min-[1400px]:table-cell',
  /** ORD — from 1536px (2xl). */
  ord: 'hidden 2xl:table-cell',
  /** Allocation · Car park · Standby — from 1800px. */
  wide: 'hidden min-[1800px]:table-cell',
} as const;

export const POOL_TIER_QUERIES: Record<keyof PoolWidthTier, string> = {
  xl: '(min-width: 1280px)',
  remarks: '(min-width: 1400px)',
  ord: '(min-width: 1536px)',
  wide: '(min-width: 1800px)',
};

/** Vehicle · Status · Date out · Ready · Replacement for. */
const ALWAYS_VISIBLE_COUNT = 5;
/** Make & model · Days out, from the xl tier. */
const XL_COUNT = 2;

const hasValue = (v: unknown) => s(v).trim() !== '';

export function poolOptionalColumns(rows: ReplacementVehicle[]): PoolOptionalColumns {
  return {
    allocation: rows.some((v) => hasValue(v.allocation)),
    carPark: rows.some((v) => hasValue(v.carParkLocation)),
  };
}

/**
 * Columns actually rendered at the current width, for group-band and
 * detail-row colSpans. A colSpan wider than the visible columns would add
 * empty grid columns that steal width from the table-fixed layout.
 */
export function poolVisibleColumnCount(cols: PoolOptionalColumns, assigning: boolean, tier: PoolWidthTier): number {
  const wide = tier.wide ? 1 + Number(cols.allocation) + Number(cols.carPark) : 0;
  return ALWAYS_VISIBLE_COUNT + (tier.xl ? XL_COUNT : 0) + Number(tier.remarks) + Number(tier.ord) + wide + Number(assigning);
}
