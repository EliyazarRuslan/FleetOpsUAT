// Client-side shapes of the vendor API responses (mirrors of the server DTOs in
// src/server/vendorPortal/repository.*.ts and src/lib/vendorPortal/dto.ts).
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';

export type { VendorLineDto, VendorQuotationDto } from '@/lib/vendorPortal/dto';

export const VENDOR_BUCKETS = ['ACTION', 'PENDING', 'AUTHORISED', 'HISTORY'] as const;
export type VendorBucket = (typeof VENDOR_BUCKETS)[number];

export interface VendorKpis {
  awaitingQuote: number;
  pendingApproval: number;
  authorised: number;
  avgApprovalHours: number | null;
}

export interface VendorJobSummary {
  workshopJobId: string;
  vehicleNumber: string;
  vehicleModel: string | null;
  jobRef: string | null;
  jobStatus: string;
  quotationId: number | null;
  quotationStatus: string | null;
  statusLabel: string;
  releasedAt: string | null;
  updatedAt: string;
}

export type VendorTimelineKind =
  | 'RELEASED'
  | 'SUBMITTED'
  | 'AMENDED'
  | 'WITHDRAWN'
  | 'APPROVED'
  | 'REJECTED'
  | 'AUTHORISED'
  | 'READY_RETURN'
  | 'SUPPLEMENTARY';

export interface VendorTimelineEntry {
  at: string;
  kind: VendorTimelineKind;
  actor: string | null;
  note: string | null;
  revision: number | null;
}

export interface VendorJobPhoto {
  index: number;
  url: string;
}

export interface VendorJobDetail {
  workshopJobId: string;
  vehicleNumber: string;
  vehicleModel: string | null;
  jobRef: string | null;
  jobStatus: string;
  ccrScope: string | null;
  ccrRemarks: string | null;
  photos: VendorJobPhoto[];
  quotations: VendorQuotationDto[];
  approvedSubtotal: number;
  timeline: VendorTimelineEntry[];
}
