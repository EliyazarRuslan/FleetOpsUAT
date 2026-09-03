export interface JobDetail {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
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

export interface TimelineEvent {
  type: string;
  status: string | null;
  remarks: string | null;
  runnerName: string | null;
  createdAt: string | null;
}

export interface DetailData {
  source: string;
  completedAt: string | null;
  job: JobDetail;
  submission: Submission | null;
  /** Actual completer stamped at completion (web user or mobile CCR/SRT). */
  completedBy?: string | null;
  runnerName: string | null;
  events: TimelineEvent[];
}

export interface DetailResponse {
  success: boolean;
  data?: DetailData;
  error?: string;
}
