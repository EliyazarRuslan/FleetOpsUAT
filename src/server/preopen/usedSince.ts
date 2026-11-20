// "Has this QC pass been used since it was given?" — the SQL the hand-over
// guard (guard.ts) and the rental open leg's baseline (baseline.ts) share, so
// the two can never disagree about a stale pass. Pure strings built from the
// constants below only; every query binds @plate (the normalised plate) and
// reads `fc_preopen_checks p` joined with INSPECTED_AT.
/** Handover events that make a QC pass stale (owner decision Q1: any physical return too). */
const USED_EVENT_TYPES = "'CHECK_OUT','EXCHANGE_OUT','CHECK_IN','EXCHANGE_IN','PICKUP'";
/** Physical returns (owner decision Q1): one after a consumption ends that handover for good. */
export const RETURN_EVENT_TYPES = "'CHECK_IN','EXCHANGE_IN','PICKUP'";
/** Hand-out events a verified job may have recorded itself; its returns always count. */
export const HANDOUT_EVENT_TYPES = "'CHECK_OUT','EXCHANGE_OUT'";
/** Lower bound on the phone's inspection clock, relative to the server's submitted_at. */
const INSPECTION_CLOCK_FLOOR_DAYS = 2;
export const INSPECTED_AT = `
    LEFT JOIN fc_vehicle_conditions vc ON vc.id = p.condition_id
    CROSS APPLY (SELECT CASE
      WHEN vc.captured_at IS NULL OR vc.captured_at >= p.submitted_at THEN p.submitted_at
      WHEN vc.captured_at < DATEADD(DAY, -${INSPECTION_CLOCK_FLOOR_DAYS}, p.submitted_at) THEN DATEADD(DAY, -${INSPECTION_CLOCK_FLOOR_DAYS}, p.submitted_at)
      ELSE vc.captured_at END AS inspected_at) ins`;

// rental_events.asset_id holds the vehicle id on today's writers but the plate
// on older rows, so the plate is matched on either side of the join.
export const PLATE_EVENTS = `
        FROM rental_events re
        LEFT JOIN vehicles v ON v.id = re.asset_id
        WHERE UPPER(REPLACE(REPLACE(COALESCE(v.vehicle_number, re.asset_id),' ',''),'-','')) = @plate`;

// A hand-over that went ahead in warn mode (settle.ts): the car left after the
// inspection, whatever the route recorded elsewhere — Delivered writes no
// rental event. Seeks IX_fc_preopen_events_plate; the event stores the same
// normalised plate. Add job only books, so its plain WARN never counts.
const WARNED_HANDOVER_SINCE_INSPECTION = `EXISTS (
        SELECT 1 FROM fc_preopen_events we
        WHERE we.vehicle_number = @plate AND we.kind = 'WARN_HANDOVER' AND we.at > ins.inspected_at
      )`;

// Timestamps: rental_events.created_at and consumed_at are SQL GETDATE();
// so is qc_signed_at (qc.ts writePass). submitted_at is NOT the
// inspection: it is the voucher's signed_at, the server GETDATE() when the
// generate ran (finalizeVoucher), which an offline phone may sync hours later.
// The inspection time is the bodywork condition's captured_at (the phone clock
// when the inspector opened the condition card), clamped to never later than
// submitted_at (a fast phone clock) and never more than INSPECTION_CLOCK_FLOOR_DAYS
// before it (a broken one); no condition → submitted_at. All are SGT wall time
// (db.ts useUTC:false), so they compare directly. The condition is a plain
// read-pool read with no lock hint, outside any transaction (HARD RULE 9).
// A pass is stale after any handover or return since the sign-off, and after
// any hand-out since the inspection: a car handed out while its check was
// still in prep or still queued on the phone (warn mode) must not read VALID
// once that check is signed.

/**
 * The predicate itself, for a row `p` whose qc_signed_at is set. `jobClause`
 * (guard only) skips a verified job's own hand-out events.
 */
export function usedSincePassSql(jobClause = ''): string {
  return `(EXISTS (
        SELECT 1${PLATE_EVENTS}
          AND re.event_type IN (${USED_EVENT_TYPES})
          AND (re.created_at > p.qc_signed_at OR (re.event_type IN (${HANDOUT_EVENT_TYPES}) AND re.created_at > ins.inspected_at))${jobClause}
      ) OR ${WARNED_HANDOVER_SINCE_INSPECTION})`;
}
