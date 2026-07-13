/** Shared types for the Accident module (Backlog + Repair Done registers). */

/** Fields editable via PATCH /api/accidents (server whitelist mirrors this). */
export type AccidentEditableField =
  | 'mxAccidentNo'
  | 'orderId'
  | 'vehicleModel'
  | 'dateOfAccident'
  | 'reportingDate'
  | 'cce'
  | 'claimType'
  | 'description'
  | 'excessAmount'
  | 'cxInvoiceNo'
  | 'undertakingLetter'
  | 'repairRemarks'
  | 'actionFollowUp'
  | 'remarks'
  | 'workshop'
  | 'estReadyDate'
  | 'dateInWs'
  | 'dateReturn'
  | 'tpInsurance'
  | 'userDriver'
  | 'customer'
  | 'sale'
  | 'mxStatus'
  | 'section';

/** Stage an inline edit; persisted when the page-level SaveBar flushes. */
export type AccidentSave = (id: string, field: AccidentEditableField, value: string) => void;

export interface AccidentRow {
  id: string;
  section: string | null;
  mxAccidentNo: string | null;
  orderId: string | null;
  vehicleNo: string;
  vehicleModel: string | null;
  dateOfAccident: string | null;
  reportingDate: string | null;
  cce: string | null;
  claimType: string | null;
  description: string | null;
  excessAmount: string | null;
  cxInvoiceNo: string | null;
  undertakingLetter: string | null;
  repairRemarks: string | null;
  actionFollowUp: string | null;
  remarks: string | null;
  workshop: string | null;
  estReadyDate: string | null;
  dateInWs: string | null;
  dateReturn: string | null;
  tpInsurance: string | null;
  userDriver: string | null;
  customer: string | null;
  sale: string | null;
  mxStatus: string | null;
  repairDoneAt: string | null;
  billedAt: string | null;
  mxClosedAt: string | null;
  daysInWs: number | null;
  isOverdue: boolean;
}

export interface AccidentStats {
  total: number;
  bySection: Record<string, number>;
  byClaimType: Record<string, number>;
  byCce: Record<string, number>;
  overdue: number;
  inWorkshop: number;
}
