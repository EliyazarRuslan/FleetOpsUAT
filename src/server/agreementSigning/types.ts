export type SigningStatus = 'placing' | 'awaiting' | 'signed' | 'unable' | 'voided' | 'replaced';
export type StampStatus = 'pending' | 'done' | 'failed';
export type UnableReason = 'customer_refused' | 'signatory_absent' | 'other';

export interface SigningRow {
  id: string;
  jobId: string;
  originalPhotoId: string;
  originalUrl: string;
  originalSha256: string;
  originalFilename: string;
  pageCount: number;
  signPage: number | null;
  boxX: number | null;
  boxY: number | null;
  boxW: number | null;
  boxH: number | null;
  status: SigningStatus;
  stampStatus: StampStatus | null;
  signerName: string | null;
  signerDesignation: string | null;
  signerNricLast4: string | null;
  signerNoNric: boolean;
  signerIdNote: string | null;
  signatureUrl: string | null;
  signatureSha256: string | null;
  witnessMobileUserId: string | null;
  witnessName: string | null;
  signedAtDevice: Date | null;
  receivedAt: Date | null;
  signedPhotoId: string | null;
  signedUrl: string | null;
  signedSha256: string | null;
  unableReason: UnableReason | null;
  unableNote: string | null;
  voidedBy: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  replacedById: string | null;
  clientSignId: string | null;
  customerEmail: string | null;
  sentTo: string | null;
  sentAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

type SigningErrorCode =
  | 'AGREEMENT_SIGN_REPLACED'
  | 'AGREEMENT_SIGN_VOIDED'
  | 'AGREEMENT_SIGN_ALREADY_SIGNED'
  | 'AGREEMENT_SIGN_NOT_OPEN_RENTAL'
  | 'AGREEMENT_SIGN_ACTIVE_EXISTS'
  | 'AGREEMENT_SIGN_BAD_STATE';

export class SigningError extends Error {
  readonly status = 409;
  constructor(readonly code: SigningErrorCode) {
    super(code);
    this.name = 'SigningError';
  }
}
