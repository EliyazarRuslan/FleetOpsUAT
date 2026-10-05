
import { TENANT } from '@/lib/tenant';

export const eligibleFleetAssetWhereWithAlias = [
  `a.siteid = '${TENANT.code}'`,
  'a.parent IS NULL',
  "a.status NOT IN ('PDI', 'SOLD', 'DECOMMISSIONED')",
  "NULLIF(LTRIM(RTRIM(a.gb_fixedasset)), '') IS NOT NULL",
].join(' AND ');
