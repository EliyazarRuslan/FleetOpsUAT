/** Shared types for the Runner Claims tab. */

export interface ClaimListRow {
  id: number;
  jobId: string;
  submittedAt: string;
  approvalStatus: string;
  tripAllowanceTotal: number | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  ccrEmail: string | null;
  token: string | null;
  source?: string;
  vehicleNumber: string | null;
  company: string | null;
  jobDate: string | null;
  detailId: string | null;
  jobPic: string | null;
  runnerName: string | null;
  photoCount: number;
  vehExpenseAmount: number | null;
  rplExpenseAmount: number | null;
  /** Times the claim's figures were amended after filing (0 = never). */
  amendmentCount: number;
}

export interface ClaimTimeline {
  linkSentAt: string | null;
  linkSentByName: string | null;
  linkSentByEmail: string | null;
  submittedAt: string | null;
  submittedByEmail: string | null;
  submittedByRunnerName: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approvedByEmail: string | null;
  approvalStatus: string;
  rejectionReason: string | null;
}

export interface ClaimDetail {
  id: number;
  jobId: string;
  submittedAt: string;
  approvalStatus: string;
  rejectionReason: string | null;
  timeline?: ClaimTimeline;
  startTime: string | null;
  endTime: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  obuNumber: string | null;
  mileage: number | null;
  /** Overtime declared on the mobile form; hours derived from the time pair. */
  overtimeStart: string | null;
  overtimeEnd: string | null;
  overtimeHours: number | null;
  overtimeReason: string | null;
  vehExpenseDeclared: boolean;
  vehExpenseAmount: number | null;
  vehExpenseRemarks: string | null;
  rplExpenseDeclared: boolean;
  rplExpenseAmount: number | null;
  rplExpenseRemarks: string | null;
  rplVehLocationFinal: string | null;
  rplCleanliness: string | null;
  ccrEmail: string | null;
  job: {
    vehicleNumber: string | null;
    vehicleModel: string | null;
    company: string | null;
    address: string | null;
    jobDate: string | null;
    detailId: string | null;
    jobPic: string | null;
    jobTiming: string | null;
    username: string | null;
    contactNumber: string | null;
    userEmail: string | null;
    rplVehLocation: string | null;
    replacementVehicle: string | null;
    replacementVehicleModel: string | null;
    jobRemarks: string | null;
    runnerName: string | null;
    runnerPhone: string | null;
  };
  photos: Array<{ id: number; kind: string; mimeType: string | null; sizeBytes: number | null }>;
}
