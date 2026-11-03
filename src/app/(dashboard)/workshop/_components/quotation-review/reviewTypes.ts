// Client mirror of GET /api/workshop/quotations/[qid]/context
// (src/server/vendorPortal/approverContext.ts → ApproverContext). Staff-only.
import type { RevisionDiff } from '@/lib/vendorPortal/revisionDiff';
import type { StaffPricingDto } from '@/lib/vendorPortal/staffDto';

export interface VendorStats90d {
  quotes: number;
  /** 0..1, or null when nothing was decided in the window. */
  approvalRate: number | null;
  medianHoursToSubmit: number | null;
  medianHoursToReadyReturn: number | null;
}

export interface ThresholdMeter {
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  approvedSubtotalOnJob: number;
  thisSubtotal: number;
  basis: number;
  threshold: number;
  processKey: string;
  approver: 'CCE' | 'Manager';
}

export interface ApproverContext {
  quotation: {
    id: number;
    ref: string;
    kind: 'ORIGINAL' | 'SUPPLEMENTARY';
    status: string;
    revision: number;
    submittedAt: string | null;
    pricing: StaffPricingDto;
  };
  vehicle: { plate: string | null; model: string | null };
  customerName: string | null;
  vendor: { id: string; name: string | null; stats90d: VendorStats90d } | null;
  threshold: ThresholdMeter;
  photos: string[];
  diff: (RevisionDiff & { fromRevision: number; toRevision: number }) | null;
  /** Vendor quote with at least one line still lacking a markup factor. */
  markupNeedsAttention: boolean;
  /** Caller may see and set customer pricing; when false those fields are null. */
  canSetMarkup: boolean;
}

export const quotationContextKey = (qid: number) => ['quotation-context', qid] as const;
