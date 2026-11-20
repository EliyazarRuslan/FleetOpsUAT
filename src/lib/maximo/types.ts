// Shared types for the Maximo work-order sync (spec 2026-11-20). Money is decimal text, never a float.

export const SYNC_STATUSES = ['PENDING', 'SYNCED', 'HELD', 'FAILED'] as const;
export const LINK_ORIGINS = ['CREATED', 'ADOPTED', 'MOCK'] as const;
export const HOLD_CODES = [
  'PLATE_MISSING',
  'ASSET_NOT_FOUND',
  'ASSET_AMBIGUOUS',
  'EXISTING_WO_NUMBER',
  'NO_APPROVED_QUOTATION',
  'JOB_MISSING',
  'GATEWAY_NOT_CONFIGURED',
  'MOCK_LINK',
  'LIVE_LINK',
  'JOB_CANCELLED',
] as const;
export const LOG_ACTIONS = ['CREATE', 'ADOPT', 'UPDATE', 'HOLD', 'RETRY', 'FAIL', 'REQUEUE'] as const;
export const TERMINAL_WO_STATUSES = ['CLOSE', 'CAN'] as const;

export type SyncStatus = (typeof SYNC_STATUSES)[number];
export type LinkOrigin = (typeof LINK_ORIGINS)[number];
export type HoldCode = (typeof HOLD_CODES)[number];
export type LogAction = (typeof LOG_ACTIONS)[number];

/** A link made in mock mode carries this origin and a work-order number with this prefix. */
export const MOCK_ORIGIN: LinkOrigin = 'MOCK';
export const MOCK_WONUM_PREFIX = 'MOCK-';

/** One plain sentence per hold, shown to staff. */
export const HOLD_REASON: Record<HoldCode, string> = {
  PLATE_MISSING: 'The job has no vehicle plate, so there is no vehicle to raise the work order against.',
  ASSET_NOT_FOUND: 'No vehicle with this plate was found in Maximo.',
  ASSET_AMBIGUOUS: 'More than one vehicle in Maximo matches this plate, so it cannot be chosen automatically.',
  EXISTING_WO_NUMBER: 'The job already carries a work order number that was typed in by hand, so it needs a person to confirm the link.',
  NO_APPROVED_QUOTATION: 'The job has no approved quotation yet.',
  JOB_MISSING: 'The workshop job could not be found.',
  GATEWAY_NOT_CONFIGURED: 'The connection to Maximo is not switched on yet, so nothing can be sent.',
  MOCK_LINK: 'This link was made in test mode and does not exist in Maximo.',
  LIVE_LINK: 'This job already has a real Maximo work order and this server is in mock mode, so nothing was sent.',
  JOB_CANCELLED: 'The workshop job was cancelled, so no work order was created.',
};

export interface WorkOrderRef {
  wonum: string;
  siteid: string;
}

export interface WorkOrderStatus extends WorkOrderRef {
  status: string;
  /** Maximo's statusdate as wall-clock text, `YYYY-MM-DDTHH:mm:ss`; never a Date (no time-zone shift). */
  statusAt: string | null;
}

export interface MaximoAsset {
  assetnum: string;
  siteid: string;
  agreement: string | null;
  customer: string | null;
}

export interface ApprovedQuotation {
  id: number;
  ref: string;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  subtotal: string;
  tax: string;
  total: string;
  approvedAt: Date | null;
}

export interface JobSnapshot {
  workshopJobId: string;
  plate: string | null;
  workshopName: string;
  vendorName: string | null;
  repairType: string;
  jobStatus: string;
  mileageIn: number | null;
  existingWoNumber: string | null;
  approved: ApprovedQuotation[];
  sig: string | null;
  subtotal: string | null;
  total: string | null;
}

export interface WorkOrderIntent {
  externalRefId: string;
  siteid: string;
  assetnum: string;
  plate: string;
  description: string;
  longDescription: string;
  worktype: 'PM' | 'CM';
  vendorCost: string;
  total: string;
  agreement: string | null;
  customer: string | null;
  mileageIn: number | null;
  vendorName: string;
}
