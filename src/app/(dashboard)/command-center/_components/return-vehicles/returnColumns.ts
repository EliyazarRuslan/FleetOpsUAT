/**
 * Width tiers for the Ready to return table so it fits its card from a 1024px
 * viewport (sidebar = 240px). Job scope shows from xl, CCR/SRT from 1400px,
 * Workshop and By from 2xl (By stacks under the status below that); the
 * expanded row carries the workshop / scope / CCR pairs.
 */
export const RETURN_COL = {
  scope: 'hidden xl:table-cell',
  ccr: 'hidden min-[1400px]:table-cell',
  wide: 'hidden 2xl:table-cell',
} as const;
