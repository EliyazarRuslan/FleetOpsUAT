// Vehicle History source — accident cases (`fc_accident_cases`).
//
// Plate-keyed (the table carries its own `vehicle_number`), so this source
// still works for a vehicle missing from the canonical master.
//
// Lifecycle caveat: `date_of_accident` and `reporting_date` are NVARCHAR in
// this table — free text inherited from the sheet import. They are shown as
// meta, never used to place the event; `created_at` (when the case was logged
// in FleetOps) and `date_return` (DATETIME2) drive the timeline.
//
// Incident cases (accident management, flag on) are emitted by
// ./accidentIncidents from their typed dates and event trail instead, so the
// legacy query skips them while that source is on.
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, toIso } from '../util';
import { fetchIncidentEvents, incidentEventStats, incidentHistoryOn } from './accidentIncidents';

const LINK = '/accidents';

interface AccidentRow {
  id: string;
  mx_accident_no: string | null;
  order_id: string | null;
  date_of_accident: string | null;
  reporting_date: string | null;
  cce: string | null;
  claim_type: string | null;
  description: string | null;
  excess_amount: string | null;
  workshop: string | null;
  mx_status: string | null;
  customer: string | null;
  repair_remarks: string | null;
  days_in_workshop: number | null;
  date_in_workshop: Date | null;
  date_return: Date | null;
  created_at: Date | null;
}

export const accidentSource: VehicleHistorySource = {
  type: 'accident',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();
    const incidents = await incidentHistoryOn(pool);

    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      // The repair dates are NOT bounded below by created_at: the sheet import
      // (scripts/import-accident-cases.ts) writes historical date_in_workshop /
      // date_return while created_at defaults to the insert time, so a 2024
      // repair can sit on a case created in 2026. Gating on created_at alone
      // would make those events unreachable from every page, so each emitted
      // timestamp gets its own upper bound.
      .query<AccidentRow>(`
        SELECT TOP (${ROW_CAP})
               id, mx_accident_no, order_id, date_of_accident, reporting_date, cce,
               claim_type, description, excess_amount, workshop, mx_status, customer,
               repair_remarks, days_in_workshop, date_in_workshop, date_return, created_at
        FROM fc_accident_cases
        WHERE vehicle_number = @plate${incidents ? ' AND incident_no IS NULL' : ''}
          AND (created_at < @to OR date_in_workshop < @to OR date_return < @to)
          AND (updated_at IS NULL OR updated_at >= @from
               OR date_in_workshop >= @from OR date_return >= @from)
        ORDER BY created_at DESC
      `);

    const legacy = compact(result.recordset.flatMap((row) => {
      const shared = metaOf({
        'MX accident no': row.mx_accident_no,
        'Order ID': row.order_id,
        'Accident date': row.date_of_accident,
        'Reported': row.reporting_date,
        'Claim type': row.claim_type,
        // NVARCHAR free text from the sheet import ("$500", "NIL", "TBC"), not
        // a DECIMAL money column — passed through verbatim rather than coerced
        // into the SGD formatting the workshop source applies to real amounts.
        Excess: row.excess_amount,
        Workshop: row.workshop,
        'MX status': row.mx_status,
        CCE: row.cce,
        Customer: row.customer,
        'Days in workshop': row.days_in_workshop,
      });

      return [
        event(row.created_at, {
          id: `accident:${row.id}:logged`,
          type: 'accident',
          title: 'Accident logged',
          actor: oneLine(row.cce),
          detail: detailLine(row.description, row.claim_type, row.workshop),
          link: LINK,
          meta: shared,
        }),
        event(row.date_in_workshop, {
          id: `accident:${row.id}:in-workshop`,
          type: 'accident',
          title: 'Accident repair started',
          actor: oneLine(row.cce),
          detail: detailLine(row.workshop, row.claim_type),
          link: LINK,
          meta: shared,
        }),
        event(row.date_return, {
          id: `accident:${row.id}:repair-done`,
          type: 'accident',
          title: 'Accident repair done',
          actor: oneLine(row.cce),
          detail: detailLine(row.repair_remarks, row.workshop),
          link: LINK,
          meta: shared,
        }),
      ];
    }));
    return incidents ? [...legacy, ...(await fetchIncidentEvents(pool, ref.vehicleNumber, range))] : legacy;
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    const incidents = await incidentHistoryOn(pool);
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) + COUNT(date_in_workshop) + COUNT(date_return) AS total,
               MIN(created_at) AS earliest
        FROM fc_accident_cases WHERE vehicle_number = @plate${incidents ? ' AND incident_no IS NULL' : ''}
      `);
    const r = result.recordset[0];
    if (!incidents) return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
    const inc = await incidentEventStats(pool, ref.vehicleNumber);
    const earliest = [toIso(r?.earliest), toIso(inc.earliest)].filter((v): v is string => v !== null).sort()[0] ?? null;
    return { count: (r?.total ?? 0) + inc.total, earliest };
  },
};
