// Client mirror of the SRT breakdown submission detail DTO
// (/api/runner/breakdown-submissions/:id).

export interface BreakdownClaimDetail {
  id: number;
  breakdownCaseId: number | null;
  jobRef: string | null;
  submittedAt: string;
  approvalStatus: string;
  rejectionReason: string | null;
  // Incident
  activationDate: string | null;
  activationTime: string | null;
  callTakenBy: string | null;
  incidentType: string | null; // ACCIDENT | BREAKDOWN
  location: string | null;
  breakdownDetails: string | null;
  remarks: string | null;
  // Vehicle (snapshot on the submission — may also be on the case)
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  // Caller
  callerName: string | null;
  callerHp: string | null;
  // Customer services
  needsReplacement: boolean | null;
  // Workshop (optional)
  workshop: string | null;
  accidentTo: string | null;
  towingVendor: string | null;
  towPhone: string | null;
  // Runner / linking info
  runnerName: string | null;
  runnerPhone: string | null;
  // Case context (if backend joins)
  breakdownCase?: {
    id: number;
    severity: string | null;
    urgency: string | null;
    towRequired: boolean | null;
    customerName: string | null;
    summary: string | null;
    reportedAt: string | null;
    resolvedAt: string | null;
  } | null;
}

/** The optional workshop block renders when any of its four fields is set. */
export function hasWorkshopInfo(claim: BreakdownClaimDetail): boolean {
  return Boolean(claim.workshop || claim.accidentTo || claim.towingVendor || claim.towPhone);
}

export function formatDateTime(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}
