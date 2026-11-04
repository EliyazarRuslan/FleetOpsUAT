// Vehicle History source — vehicle condition captures (`fc_vehicle_conditions`):
// the check-out / check-in / checklist a CCR records on a voucher leg.
//
// The table stores plates normalised (upper-case, no spaces), so the bound
// plate is normalised the same way and the equality seeks IX_vc_vehicle_role.
// Contributes nothing until the condition migration has run.
//
// Pre-open QC (flag on): the pre-open check's CHECKLIST capture is titled
// "Pre-open check", and the pre-open trail (./preopenEvents) is appended the
// way ./accident folds in ./accidentIncidents. Flag off = identical output and
// no extra query.
import { getReadPool, sql } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import type { ConditionRole } from '@/lib/vehicleCondition/types';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { CHECK_ROW_COLUMNS, CHECK_ROW_FROM, mapCheckRow, type VehicleCheckRow } from '@/server/vehicleCondition/staffList';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, event, metaOf, normalizePlate, oneLine, toIso } from '../util';
import { fetchPreopenEvents, preopenEventStats, preopenHistoryOn } from './preopenEvents';

const TITLE: Record<ConditionRole, string> = {
  CHECK_OUT: 'Check-out',
  CHECK_IN: 'Check-in',
  CHECKLIST: 'Checklist',
};

/** "2 new (1 major) · fuel −2/8 · 412 km" — only the parts that are known. */
export function conditionDetail(r: Pick<VehicleCheckRow, 'newMarks' | 'fuelShortfallEighths' | 'kmDriven'>): string {
  const total = r.newMarks.minor + r.newMarks.major;
  const parts = [total > 0 ? `${total} new${r.newMarks.major > 0 ? ` (${r.newMarks.major} major)` : ''}` : 'No new damage'];
  const fuel = r.fuelShortfallEighths;
  if (fuel != null && fuel !== 0) parts.push(`fuel ${fuel > 0 ? '−' : '+'}${Math.abs(fuel)}/8`);
  if (r.kmDriven != null) parts.push(`${r.kmDriven.toLocaleString('en-SG')} km`);
  return parts.join(' · ');
}

function titleOf(r: VehicleCheckRow, preopenTitles: boolean): string {
  if (preopenTitles && r.role === 'CHECKLIST' && r.voucherType === PREOPEN_VOUCHER_TYPE) return 'Pre-open check';
  return TITLE[r.role] ?? 'Vehicle check';
}

/** `preopenTitles` is true only while the pre-open flag is on (HARD RULE 4). */
export function conditionEvent(r: VehicleCheckRow, preopenTitles = false): VehicleTimelineEvent | null {
  return event(r.capturedAt, {
    id: `condition:${r.conditionId}`,
    type: 'condition',
    title: titleOf(r, preopenTitles),
    actor: oneLine(r.inspector),
    detail: conditionDetail(r),
    link: `/vehicle-checks?id=${encodeURIComponent(r.conditionId)}`,
    meta: metaOf({
      Agreement: r.agreementNo,
      'Pre-existing': r.preExisting || null,
      Resolved: r.resolved || null,
      Locked: r.locked ? 'Yes' : 'No',
      'Sent to customer': r.sentAt,
    }),
  });
}

export const conditionSource: VehicleHistorySource = {
  type: 'condition',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();
    if (!(await hasVehicleConditionSchema(pool))) return [];
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), normalizePlate(ref.vehicleNumber))
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query(`
        SELECT TOP (${ROW_CAP}) ${CHECK_ROW_COLUMNS}
        ${CHECK_ROW_FROM}
        WHERE c.vehicle_number = @plate AND c.captured_at >= @from AND c.captured_at < @to
        ORDER BY c.captured_at DESC
      `);
    const preopenTitles = preopenQcEnabled();
    const captures = compact((result.recordset as Record<string, unknown>[]).map((r) => conditionEvent(mapCheckRow(r), preopenTitles)));
    if (!(await preopenHistoryOn(pool))) return captures;
    return [...captures, ...(await fetchPreopenEvents(pool, ref.vehicleNumber, range))];
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    if (!(await hasVehicleConditionSchema(pool))) return { count: 0, earliest: null };
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), normalizePlate(ref.vehicleNumber))
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) AS total, MIN(captured_at) AS earliest
        FROM fc_vehicle_conditions WHERE vehicle_number = @plate
      `);
    const r = result.recordset[0];
    if (!(await preopenHistoryOn(pool))) return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
    const pre = await preopenEventStats(pool, ref.vehicleNumber);
    const earliest = [toIso(r?.earliest), toIso(pre.earliest)].filter((v): v is string => v !== null).sort()[0] ?? null;
    return { count: (r?.total ?? 0) + pre.total, earliest };
  },
};
