// Shapes returned by GET /api/breakdowns for the Recoveries surface.

/** Source detailing job a case was replicated from (breakdown-lane jobs and
 *  failed-workshop accidents). Only the fields the case surface reads. */
export interface SourceJob {
  id: string;
  detailId: string | null;
  jobType: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  address: string | null;
  customerName: string | null;
  contactNumber: string | null;
  company: string | null;
  jobPic: string | null;
  jobTime: string | null;
  replacementDecision: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  remarks: string | null;
  workshopScopes: string | null;
  status: string | null;
}

export interface BreakdownCase {
  id: string;
  vehicleId: string;
  status: string;
  severity: string;
  urgency: string | null;
  summary: string;
  location: string | null;
  towRequired: boolean;
  workshopName: string | null;
  recoveryTeam: string | null;
  towVendor: string | null;
  onsiteVendor: string | null;
  recoveryStatus: string | null;
  appointmentAt: string | null;
  customerName: string | null;
  customerPhone: string | null;
  incidentType: string | null;
  claimType: string | null;
  assignedTo: number | null;
  assignedCce: string | null;
  reportedAt: string;
  resolvedAt: string | null;
  minutesSinceReport: number;
  vehicle: { vehicleNumber: string; model: string; cceOwner: string | null };
  reportedByUser: { fullName: string } | null;
  assignedToUser: { fullName: string } | null;
  /** SRT holding the case (latest active mobile dispatch, else assigned_to) —
   *  null = unclaimed in the shared pool. */
  holderName: string | null;
  // Mobile-submitted evidence + keyed info (from the mobile breakdown/accident form).
  mobilePhotos?: { id: string; url: string }[];
  mobileReport?: {
    callerName: string;
    callerPhone: string;
    breakdownDetails: string;
    /** What the SRT did on site (mobile report). */
    actionTaken?: string | null;
    remarks: string | null;
    workshop: string | null;
    towingVendor: string | null;
    towPhone: string | null;
    jobType: string;
    submittedAt: string;
  } | null;
  /** Replicated-from-planner cases carry their source job, which the expanded
   *  row loads in full and renders as the board's job detail panel. */
  sourceJob?: SourceJob | null;
}
