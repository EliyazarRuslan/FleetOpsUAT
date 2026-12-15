import type { PhotoCaption } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

export interface JobDetail {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  agreementNo?: string | null;
  agreementStatus?: string | null;
  company: string | null;
  username: string | null;
  contactNumber: string | null;
  userEmail: string | null;
  address: string | null;
  jobPic: string | null;
  jobScope: string | null;
  jobType: string | null;
  timeSlot: string | null;
  jobDate: string | null;
  jobTime: string | null;
  dateOfActualDetail: string | null;
  detailId: string | null;
  remarks: string | null;
  /** Mobile Action Taken. */
  actionTaken?: string | null;
  status: string | null;
  runnerStatus: string | null;
  taskStatus: string | null;
  pickUpBy: string | null;
}

export interface Submission {
  ccrEmail: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  approvalStatus: string | null;
  submittedAt: string | null;
  approvedByName: string | null;
  approvedByEmail: string | null;
}

/** One vehicle expense row as filed on the mobile form. */
export interface ReportExpenseRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}

/** Snapshot of the latest filed mobile report for the job. */
export interface ReportSnapshot {
  vepNumber: string | null;
  replacementVepNumber: string | null;
  fuelType: string | null;
  replacementFuelType: string | null;
  replacementVehicle: string | null;
  expenses: ReportExpenseRow[];
}

export interface TimelineEvent {
  type: string;
  status: string | null;
  remarks: string | null;
  runnerName: string | null;
  createdAt: string | null;
}

export interface JobAttachments {
  urls: string[];
  /** url → visit scope + capture time, or a Vehicle Checklist tag. */
  captions: Record<string, PhotoCaption>;
}

export interface DetailData {
  source: string;
  completedAt: string | null;
  job: JobDetail;
  submission: Submission | null;
  /** Latest filed mobile report (VEP numbers, fuel types, expenses); null when none. */
  report?: ReportSnapshot | null;
  /** Actual completer stamped at completion (web user or mobile CCR/SRT). */
  completedBy?: string | null;
  runnerName: string | null;
  events: TimelineEvent[];
  /** Photos / videos / PDFs captured on the job (mobile visits, checklist, web uploads). */
  attachments?: JobAttachments;
}

export interface DetailResponse {
  success: boolean;
  data?: DetailData;
  error?: string;
}
