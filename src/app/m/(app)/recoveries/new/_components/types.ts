// ── New Recovery Job form — shared shapes ────────────────────────────────────
// API shapes follow the /api/mobile contract.

import type { WorkshopInfo } from '@/lib/mobile/workshopInfo';

/** One row of GET /api/mobile/job-types?category=RECOVERY. */
export interface JobTypeOption {
  id: string;
  label: string;
}

/** One assignable SRT from GET /api/mobile/srt-roster. */
export interface SrtRosterEntry {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

/** Fleet-master snapshot from GET /api/mobile/vehicle-lookup — null for an
 *  unknown plate. */
export interface VehicleLookup {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
  obuNumber: string | null;
  fuelType: string | null;
  /** Read-only Workshop information card; null off the fleet listing (or
   *  offline). Fills no field — the SRT picks the workshop. */
  info: WorkshopInfo | null;
}

export type ReplacementDecision = 'NEEDED' | 'NONE';

/** One Workshop & Job Scope visit row. */
export interface ScopePair {
  workshop: string;
  scope: string;
}

/** Schedule + claim/allowance + overtime block — Recovery Form parity. The
 *  claim/OT values ride the job's mobile draft; money is raised at report
 *  submit, not creation. */
export interface ClaimState {
  detailDate: string;
  startTime: string;
  numberOfDetail: string;
  totalTripAllowance: string;
  claim12: boolean;
  claim25: boolean;
  claim32: boolean;
  claim40: boolean;
  overtimeStart: string;
  overtimeEnd: string;
  overtimeReason: string;
}

export type SetClaimField = <K extends keyof ClaimState>(key: K, value: ClaimState[K]) => void;

export interface CreateRecoveryPayload {
  vehicleNumber: string;
  vehicleModel?: string;
  replacementVehicle?: string;
  replacementVehicleModel?: string;
  company?: string;
  customerName?: string;
  customerPhone?: string;
  location?: string;
  workshop?: string;
  scope: string;
  jobPic?: string;
  replacementDecision: ReplacementDecision;
  remarks?: string;
  assignToMobileUserId?: string;
  workshopScopes?: ScopePair[];
  detailDate?: string;
  startTime?: string;
  draft?: Record<string, string | boolean | number>;
}

export interface CreateRecoveryResponse {
  jobId: string;
  caseId: string | null;
  detailId: string | null;
  replicated: boolean;
}

/** Every field is a string so the whole form is one flat controlled record.
 *  `obuNumber` / `fuelType` are read-only mirrors of the fleet record — the
 *  autofill writes them and nothing else does. */
export interface FormState {
  vehicleNumber: string;
  vehicleModel: string;
  replacementVehicle: string;
  replacementVehicleModel: string;
  obuNumber: string;
  fuelType: string;
  company: string;
  customerName: string;
  customerPhone: string;
  location: string;
  scope: string;
  jobPic: string;
  workshop: string;
  remarks: string;
}

export const EMPTY_FORM: FormState = {
  vehicleNumber: '',
  vehicleModel: '',
  replacementVehicle: '',
  replacementVehicleModel: '',
  obuNumber: '',
  fuelType: '',
  company: '',
  customerName: '',
  customerPhone: '',
  location: '',
  scope: '',
  jobPic: '',
  workshop: '',
  remarks: '',
};

export type SetField = <K extends keyof FormState>(key: K, value: string) => void;
