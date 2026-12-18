/** Client shapes of the agreement-signing routes (dates arrive as ISO strings). */
import type { Box } from '@/lib/agreementSigning/box';

export type SigningStatus = 'placing' | 'awaiting' | 'signed' | 'unable' | 'voided' | 'replaced';
export type StampStatus = 'pending' | 'done' | 'failed';

export interface PageInfo { width: number; height: number; cropX: number; cropY: number; rotate: number }

export interface SigningSummary {
  id: string;
  status: SigningStatus;
  stampStatus: StampStatus | null;
  originalUrl: string;
  originalFilename: string;
  pageCount: number;
  signPage: number | null;
  box: Box | null;
  signerName: string | null;
  signerDesignation: string | null;
  signerId: string | null;
  witnessName: string | null;
  signedAt: string | null;
  signedUrl: string | null;
  unableReason: string | null;
  unableNote: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  replacedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Placement {
  pages: PageInfo[];
  pageImageUrls: string[];
  defaultSignPage: number;
  /** Stored (unrotated) space. */
  defaultBox: Box;
}

export interface JobSigning {
  active: SigningSummary | null;
  history: SigningSummary[];
  placement: Placement | null;
}

/** One attachment tile tied to a signing (GET attachments `signings`). */
export interface SigningTile {
  photoId: string;
  role: 'original' | 'signed';
  signingId: string;
  status: SigningStatus;
  stampStatus: StampStatus | null;
  signerName: string | null;
  unableReason: string | null;
  noOpenVisit: boolean;
  jobFailed: boolean;
}

export const ACTIVE_SIGNING_STATUSES: ReadonlySet<string> = new Set(['placing', 'awaiting', 'signed', 'unable']);

/** Asks the section to open placement for one signing (bumped `seq` = a new ask). */
export interface PlaceRequest { seq: number; signingId: string }
