import type sql from 'mssql';

import { eligibleFleetAssetWhereWithAlias } from '@/lib/fleet-filters';

import { TENANT } from '@/lib/tenant';
export interface FleetStatsSummary {
  total: number;
  hiredOut: number;
  notReady: number;
  idle: number;
  booked: number;
  utilizationRate: number;
}

export const gbcrHiredAssetsCte = `
  WITH hired_assets AS (
    SELECT DISTINCT b.vehiclenum
    FROM pluspagreement a
    INNER JOIN gb_cavehicles b
      ON a.gb_entity = b.siteid
     AND a.agreement = b.canum
     AND a.revisionnum = b.carevisionnum
    WHERE a.status = 'ACTIVE'
      AND a.gb_entity = '${TENANT.code}'
      AND a.agreement NOT LIKE '%~%'
  )
`;

export const gbcrFleetSummarySelect = `
  SELECT
    COUNT(*) as total,
    SUM(CASE WHEN h.vehiclenum IS NOT NULL THEN 1 ELSE 0 END) as hiredOut,
    SUM(CASE WHEN a.status = 'NOT READY' THEN 1 ELSE 0 END) as notReady,
    SUM(CASE WHEN a.status = 'IDLE' THEN 1 ELSE 0 END) as idle,
    SUM(CASE WHEN a.status = 'BOOKED' THEN 1 ELSE 0 END) as booked
  FROM asset a
  LEFT JOIN hired_assets h ON h.vehiclenum = a.assetnum
  WHERE ${eligibleFleetAssetWhereWithAlias}
`;

export const gbcrFleetSummaryQuery = `${gbcrHiredAssetsCte}\n${gbcrFleetSummarySelect}`;

export function normalizeFleetStatsRow(row: Record<string, unknown> | undefined): FleetStatsSummary {
  const total = Number(row?.total || 0);
  const hiredOut = Number(row?.hiredOut || 0);
  const notReady = Number(row?.notReady || 0);
  const idle = Number(row?.idle || 0);
  const booked = Number(row?.booked || 0);

  return {
    total,
    hiredOut,
    notReady,
    idle,
    booked,
    utilizationRate: total > 0 ? parseFloat(((hiredOut / total) * 100).toFixed(1)) : 0,
  };
}

export async function fetchGbcrFleetSummary(pool: sql.ConnectionPool): Promise<FleetStatsSummary> {
  const result = await pool.request().query(gbcrFleetSummaryQuery);
  return normalizeFleetStatsRow(result.recordset[0]);
}
