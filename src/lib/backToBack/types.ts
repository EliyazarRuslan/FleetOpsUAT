// Back-To-Back (spec 2026-12-02): on a workshop-return visit, replacement A is
// not on site, so the CCR hands back customer car R and collects the customer's
// other leased car B instead. One fc_back_to_back row per Back-To-Back.
// Labels: R = customer car back from workshop; A = replacement with the
// customer; B = customer's other leased car collected instead.
// Pure vocabulary, client-safe.

export const BACK_TO_BACK_TABLE = 'fc_back_to_back';

/** OPEN = A still owed by the customer; CLOSED = A collected; UNDONE = office reversed it. */
export const BACK_TO_BACK_STATUSES = ['OPEN', 'CLOSED', 'UNDONE'] as const;
export type BackToBackStatus = (typeof BACK_TO_BACK_STATUSES)[number];

/** How an OPEN row closed: A collected on B's return (SWAP), collected separately
 *  by the office (SEPARATE), or B's return became the next Back-To-Back (CHAINED). */
export const BACK_TO_BACK_CLOSED_HOW = ['SWAP', 'SEPARATE', 'CHAINED'] as const;
export type BackToBackClosedHow = (typeof BACK_TO_BACK_CLOSED_HOW)[number];

export const BACK_TO_BACK_REASON_CODES = ['NOT_ON_SITE', 'CUSTOMER_REQUEST', 'OTHER'] as const;
export type BackToBackReasonCode = (typeof BACK_TO_BACK_REASON_CODES)[number];

/** Column widths of fc_back_to_back the app validates against. */
export const BACK_TO_BACK_LIMITS = {
  plate: 20,
  customerCode: 50,
  company: 200,
  reasonText: 500,
  remark: 500,
  photoUrl: 400,
  name: 200,
  jobId: 100,
  mobileUserId: 100,
} as const;

/** One fc_back_to_back row. Timestamps are SGT wall time as ISO with an explicit offset, e.g. 2026-12-02T18:15:00.000+08:00. */
export interface BackToBackRecord {
  id: number;
  sourceJobId: string;
  sourcePairSeq: number;
  bJobId: string | null;
  /** R — the customer car handed back on the source visit. */
  customerVehicle: string;
  /** A — the replacement that stays with the customer. */
  plannedVehicle: string;
  /** B — the customer's other leased car collected instead. */
  actualVehicle: string;
  customerCode: string | null;
  company: string;
  reason: BackToBackReasonCode;
  reasonText: string | null;
  remark: string | null;
  photoUrl: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  createdByMobileUserId: string;
  createdByName: string;
  createdAt: string | null;
  status: BackToBackStatus;
  closedHow: BackToBackClosedHow | null;
  closedAt: string | null;
  closedBy: string | null;
  chainRootId: number | null;
  undoneAt: string | null;
  undoneBy: string | null;
  undoReason: string | null;
}
