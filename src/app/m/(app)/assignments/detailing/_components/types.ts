// ── Detailing form state ───────────────────────────────────────────────────
// Shared by the page (owns the state) and its presentational section
// components (read values, write via `set`).

import type { OutsourceType } from '@/lib/recoveries/vehicleOutcome';

/** One CCR-declared vehicle expense row (Jotform "Vehicle Expense" columns:
 *  Type, Amount, Billable to Customer, CCR Claim + receipt photos). */
export interface VehicleExpenseRow {
  type: string;
  /** Decimal string, SGD (money convention: 2dp, never cents). */
  amount: string;
  billable: '' | 'YES' | 'NO';
  ccrClaim: '' | 'YES' | 'NO';
  /** Uploaded receipt photo URLs (/uploads/ paths). */
  photoUrls: string[];
  /** Which of the job's plates this expense was for. '' = unspecified. */
  forVehicle: '' | 'USER' | 'REPLACEMENT';
}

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
  agreementNo: string | null;
  agreementStatus: string | null;
  obuNumber: string;
  fuelType: string;
  /** CCR-typed VEP numbers — the fleet master has no VEP number column. */
  vepNumber: string;
  replacementVepNumber: string;
  /** Read-only from the fleet master, like fuelType. */
  replacementFuelType: string;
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
  /** What was done on the job — required by default (Settings → Required Fields). */
  actionTaken: string;
  /** Recovery Form only: where the customer's vehicle is when the CCR leaves.
   *  '' = not chosen yet (the form may default it from the replacement). */
  vehicleOutcome: VehicleOutcome;
  /** Recovery Form, "Sent to workshop" only: which workshop. */
  workshopName: string;
  /** Recovery Form, "Outsourced" only: which vendor took over. */
  towVendor: string;
  /** Outsourced only — what the vendor was called for (Tyre / Battery / Towing). */
  outsourceType: '' | OutsourceType;
  numberOfDetail: string;
  /** Why No. of Detail is above 1 — required by the form once it is; '' at 1. */
  detailReason: string;
  claim12: boolean;
  claim25: boolean;
  /** SRT-only tier — offered on Recovery/Breakdown (CRSR) jobs, never on
   *  detailing jobs. */
  claim32: boolean;
  claim40: boolean;
  totalTripAllowance: string;
  /** Overtime — all optional ("" = none claimed). Both times or neither; the
   *  hour count is derived from the pair, never stored in form state. */
  overtimeStart: string;
  overtimeEnd: string;
  overtimeReason: string;
  /** Vehicle expenses (Petrol / EV Charging / ERP / Car Park / Car Wash /
   *  Taxi/Grab) — serialized into the draft as JSON. */
  expenses: VehicleExpenseRow[];
  // Notes
  remarks: string;
}

/** Single-field updater the page passes down to each section. */
/** Recovery Form outcome: RETURNED / OUTSOURCED complete the job, WORKSHOP parks it at Workshop. */
export type VehicleOutcome = '' | 'RETURNED' | 'WORKSHOP' | 'OUTSOURCED';

export type SetField = <K extends keyof FormState>(key: K, value: FormState[K]) => void;

/** Per-field validation messages, keyed by FormState field. */
export type FieldErrors = Partial<Record<keyof FormState, string>>;
