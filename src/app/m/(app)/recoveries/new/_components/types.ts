// ── New Recovery Job form — shared shapes ────────────────────────────────────
// API shapes follow the /api/mobile contract.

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
}

export type ReplacementDecision = 'NEEDED' | 'NONE';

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
