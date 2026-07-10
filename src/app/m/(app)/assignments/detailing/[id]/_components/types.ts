// ── Detailing form state ───────────────────────────────────────────────────
// Shared by the page (owns the state) and its presentational section
// components (read values, write via `set`).

export interface FormState {
  // Linkage
  detailingJobId: string;
  dispatchId: string;
  // Job
  detailNo: string;
  /** Job types — one entry per select row; persisted as a CSV string. */
  purposeOfDetail: string[];
  jobPic: string;
  reference: string;
  // Vehicle
  vehicleNumber: string;
  vehicleModel: string;
  replacementVehicle: string;
  replacementVehicleModel: string;
  obuNumber: string;
  fuelType: string;
  // Customer
  company: string;
  userName: string;
  contactNumber: string;
  // Schedule
  detailDate: string;
  startTime: string;
  timeSlot: string;
  addressOfDetail: string;
  // Claim / Allowance
  numberOfDetail: string;
  claim12: boolean;
  claim25: boolean;
  claim40: boolean;
  totalTripAllowance: string;
  // Notes
  remarks: string;
}

/** Single-field updater the page passes down to each section. */
export type SetField = <K extends keyof FormState>(key: K, value: FormState[K]) => void;

/** Per-field validation messages, keyed by FormState field. */
export type FieldErrors = Partial<Record<keyof FormState, string>>;
