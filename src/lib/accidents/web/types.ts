/**
 * What the staff incident API returns (spec 2026-10-23 §5). Client-safe:
 * plain JSON shapes only. NRICs are masks everywhere; the one clear value
 * comes from the audited reveal endpoint and is never stored client-side.
 */
import type { LegacyExcessLine } from '../costs';
import type { AccidentEventKind, AccidentSeverity, AccidentStatus, AttachmentKind, CostClaimType, CostPayer, CostType, ReportStatus } from '../vocabulary';

export interface IncidentTimeline {
  accidentAt: string | null;
  notifiedAt: string | null;
  reportFiledAt: string | null;
  claimSubmittedAt: string | null;
  surveyorAt: string | null;
  repairApprovedAt: string | null;
  vehicleReturnedAt: string | null;
  clearedAt: string | null;
}

export interface IncidentCaseDto {
  id: string;
  incidentNo: string;
  vehicleNo: string;
  vehicleModel: string | null;
  status: AccidentStatus;
  severity: AccidentSeverity | null;
  section: string | null;
  description: string | null;
  rentalAgreementNo: string | null;
  driverName: string | null;
  customerId: string | null;
  customer: string | null;
  mxAccidentNo: string | null;
  timeline: IncidentTimeline;
  insurance: {
    insurer: string | null;
    policyNo: string | null;
    coverage: string | null;
    claiming: string | null;
    claimStatus: string | null;
    claimOutcome: string | null;
    disputeReason: string | null;
  };
  repair: {
    workshop: string | null;
    workshopJobId: string | null;
    estReadyDate: string | null;
    dateInWs: string | null;
    dateReturn: string | null;
    daysInWs: number | null;
  };
  daysDown: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatementAttachmentDto {
  id: string;
  kind: AttachmentKind;
  fileName: string | null;
  contentType: string | null;
  linkUrl: string | null;
  createdAt: string;
}

/** A statement as staff see it: masked form, signer roles/times (never image urls), file handles. */
export interface StaffStatementDto {
  id: string;
  caseId: string;
  incidentNo: string | null;
  vehicleNo: string | null;
  status: ReportStatus;
  revision: number;
  form: Record<string, unknown>;
  signatures: Array<{ role: string; name: string | null; signedAt: string }>;
  signedAt: string | null;
  hasPdf: boolean;
  hasSketch: boolean;
  attachments: StatementAttachmentDto[];
  voidReason: string | null;
  startedBy: 'MOBILE' | 'OFFICE';
  updatedAt: string;
}

export interface CostLineDto {
  id: string;
  costType: CostType;
  claimType: CostClaimType;
  payer: CostPayer;
  amount: string;
  invoiceNo: string | null;
  note: string | null;
  createdAt: string;
}

export interface CostsDto {
  lines: CostLineDto[];
  totals: { total: string; byClaimType: Partial<Record<CostClaimType, string>>; byPayer: Partial<Record<CostPayer, string>> };
  legacy: LegacyExcessLine[];
}

export interface CaseAttachmentDto {
  id: string;
  reportId: string | null;
  kind: AttachmentKind;
  fileName: string | null;
  contentType: string | null;
  linkUrl: string | null;
  hasFile: boolean;
  createdAt: string;
}

export interface CaseEventDto {
  id: number;
  kind: AccidentEventKind;
  from: string | null;
  to: string | null;
  note: string | null;
  actorName: string | null;
  at: string;
}

export interface IncidentDetailDto {
  case: IncidentCaseDto;
  statements: StaffStatementDto[];
  costs: CostsDto;
  attachments: CaseAttachmentDto[];
  events: CaseEventDto[];
}
