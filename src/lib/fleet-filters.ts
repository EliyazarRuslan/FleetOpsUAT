export const eligibleFleetAssetWhere = [
  "siteid = 'GBCR'",
  'parent IS NULL',
  "status NOT IN ('PDI', 'SOLD', 'DECOMMISSIONED')",
  "NULLIF(LTRIM(RTRIM(gb_fixedasset)), '') IS NOT NULL",
].join(' AND ');

export const eligibleFleetAssetWhereWithAlias = [
  "a.siteid = 'GBCR'",
  'a.parent IS NULL',
  "a.status NOT IN ('PDI', 'SOLD', 'DECOMMISSIONED')",
  "NULLIF(LTRIM(RTRIM(a.gb_fixedasset)), '') IS NOT NULL",
].join(' AND ');
