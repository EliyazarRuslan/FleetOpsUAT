/** One row of GET /api/detailing/completed. */
export interface CompletedJob {
  id: string;
  jobDate: string | null;
  timeSlot: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobPic: string | null;
  jobScope: string | null;
  pickUpBy: string | null;
  detailId: string | null;
  taskStatus: string | null;
  runnerStatus: string | null;
  completedAt: string | null;
  submissionId: number | null;
  tripAllowanceTotal: number | null;
  claimApprovalStatus: string | null;
  source: string | null;
  reopenStatus?: string | null;
  reopenRequestedBy?: string | null;
}
