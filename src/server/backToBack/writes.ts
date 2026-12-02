// What a Back-To-Back confirm (or close) wrote, in order — returned to the
// caller and kept in the audit entry, so undo (Task 6) and the audit trail know
// exactly which rows changed. `before` values are what the row held before the
// confirm changed it.

export type BackToBackWrite =
  | { kind: 'LEDGER_ROW_INSERTED'; table: 'fc_back_to_back'; id: number }
  | {
      kind: 'SOURCE_VISIT_RETURNED';
      table: 'fc_detailing_jobs';
      jobId: string;
      pairSeq: number | null;
      returnedAt: string;
      replacementKeptAt: string;
      /** Set when this confirm claimed the visit's trip incentive (first Return of the pair). */
      incentiveClaimedAt: string | null;
      backToBackId: number;
    }
  | {
      kind: 'B_JOB_CREATED';
      table: 'fc_detailing_jobs';
      jobId: string;
      vehicle: string;
      replacementVehicle: string;
      jobRef: string | null;
    }
  | {
      kind: 'DISPATCH_CREATED';
      table: 'fc_mobile_dispatches';
      caseType: 'DETAILING';
      caseId: string;
      mobileUserId: string;
    }
  | { kind: 'COVER_EVENT_CLOSED'; table: 'fc_replacement_events'; coveringVehicle: string; rootVehicle: string }
  | { kind: 'COVER_EVENT_OPENED'; table: 'fc_replacement_events'; coveringVehicle: string; rootVehicle: string }
  | {
      kind: 'POOL_REPOINTED';
      table: 'fc_replacement_pool';
      vehicle: string;
      before: string | null;
      after: string;
      rows: number;
    }
  | {
      kind: 'AVAILABILITY_REPOINTED';
      table: 'fc_vehicle_availability';
      vehicle: string;
      before: string | null;
      after: string | null;
      rows: number;
    }
  | {
      kind: 'CUSTODY_OPENED';
      table: 'fc_vehicle_custody';
      id: number;
      vehicle: string;
      jobId: string;
      /** True when an open leg for (B, B's job) already existed and was reused. */
      existing: boolean;
    }
  | {
      kind: 'CUSTODY_CLOSED';
      table: 'fc_vehicle_custody';
      vehicle: string;
      jobId: string;
      note: string;
      /** Open legs closed (0 = none was open). */
      rows: number;
    }
  | {
      /** OPEN → CLOSED: SWAP (A collected on B's return), SEPARATE (office), CHAINED (B's return became the next Back-To-Back). */
      kind: 'LEDGER_ROW_CLOSED';
      table: 'fc_back_to_back';
      id: number;
      how: 'SWAP' | 'SEPARATE' | 'CHAINED';
    }
  | {
      /** A's last root released: pool row freed and set to `status` (availability mirrored when it said Replacement). */
      kind: 'COVER_RELEASED';
      table: 'fc_replacement_pool';
      vehicle: string;
      status: string;
      poolRows: number;
      availabilityRows: number;
    }
  | {
      /** Office "A collected separately": B's job continues with no replacement. */
      kind: 'B_JOB_REPLACEMENT_DROPPED';
      table: 'fc_detailing_jobs';
      jobId: string;
      rows: number;
    }
  | {
      kind: 'HISTORY_RECORDED';
      table: 'fc_detailing_job_actions';
      jobId: string;
      action: 'BACK_TO_BACK' | 'JOB_CREATED' | 'JOB_CANCELLED';
    }
  // ── Undo (office, Task 6) ──
  | { kind: 'LEDGER_ROW_UNDONE'; table: 'fc_back_to_back'; id: number }
  | {
      /** Undoing a chain link: the link before it (closed CHAINED) is OPEN again — A is owed on its B job once more. */
      kind: 'LEDGER_ROW_REOPENED';
      table: 'fc_back_to_back';
      id: number;
    }
  | { kind: 'B_JOB_CANCELLED'; table: 'fc_detailing_jobs'; jobId: string; before: string | null }
  | { kind: 'DISPATCH_CANCELLED'; table: 'fc_mobile_dispatches'; caseType: 'DETAILING'; caseId: string; rows: number }
  | {
      /** The source job back to Ready To Return with A owed (its returned visit keeps returnedAt). */
      kind: 'SOURCE_JOB_REOPENED';
      table: 'fc_detailing_jobs';
      jobId: string;
      before: string | null;
      pairSeq: number | null;
    };

export type BackToBackWriteKind = BackToBackWrite['kind'];
