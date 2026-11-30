/**
 * Wire shape of GET /api/detailing/[id]/claims — shared by the route and the
 * Command Center "Claim / Allowance" card so both sides agree on one DTO.
 */
import type { LineAmendment } from '@/lib/earningsLedger/types';
import type { ReportExpense } from './reportExpenses';

/** One effective (unsuperseded) mobile report behind a claim submission. */
export interface ClaimReport {
  id: string;
  visitSeq: number | null;
  numberOfDetail: number;
  majorJobClaim: string | null;
  totalTripAllowance: number;
  remarks: string | null;
  /** Why No. of Detail is above 1, in the CCR's words. */
  detailReason: string | null;
  /** Amendment chain, newest first. */
  amendments: LineAmendment[];
  /** Vehicle expenses the CCR declared on this visit's form (petrol, toll, …). */
  expenses: ReportExpense[];
}

/** Top-up/claw-back raised when an approved claim was amended. */
export interface ClaimDelta {
  id: number;
  detailsDelta: number;
  amountDelta: number;
  reason: string;
  approvalStatus: string;
}

export interface ClaimSubmission {
  id: number;
  submittedBy: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  overtimeStart: string | null;
  overtimeEnd: string | null;
  overtimeHours: number | null;
  overtimeReason: string | null;
  approvalStatus: string | null;
  approvedByName: string | null;
  rejectionReason: string | null;
  submittedAt: string | null;
  source: string | null;
  amendmentCount: number;
  reports: ClaimReport[];
  deltas: ClaimDelta[];
}
