/**
 * Boundary schemas for accident cases, status changes, attachments and report
 * voiding (spec 2026-10-23 §3). The SAS form itself lives in ./sasForm.ts and
 * cost lines in ./costs.ts.
 */
import { z } from 'zod';
import { httpsUrl, isoDateTime, personId, plate, uploadUrl } from './sasFields';
import { sasDraftSchema } from './sasForm';
import { ACCIDENT_STATUSES, ATTACHMENT_KINDS, SEVERITIES } from './vocabulary';

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const caseCreateSchema = z.strictObject({
  vehicleNo: plate,
  severity: z.enum(SEVERITIES).optional(),
  accidentAt: isoDateTime.optional(),
  rentalAgreementNo: optionalText(50),
  driverName: optionalText(200),
  customerId: optionalText(100),
  description: optionalText(2000),
});
export type CaseCreateInput = z.infer<typeof caseCreateSchema>;

export const statusChangeSchema = z.strictObject({
  to: z.enum(ACCIDENT_STATUSES),
  note: optionalText(1000),
});
export type StatusChangeInput = z.infer<typeof statusChangeSchema>;

export const attachmentInputSchema = z.strictObject({
  kind: z.enum(ATTACHMENT_KINDS),
  reportId: optionalText(100),
  url: uploadUrl.optional(),
  linkUrl: httpsUrl.optional(),
  fileName: optionalText(255),
  contentType: optionalText(100),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
}).refine(
  (a) => (a.kind === 'VIDEO_LINK' ? !!a.linkUrl && !a.url : !!a.url && !a.linkUrl),
  'A video needs a link; every other attachment needs an uploaded file',
);
export type AttachmentInput = z.infer<typeof attachmentInputSchema>;

export const voidReportSchema = z.strictObject({ reason: z.string().trim().min(1).max(500) });

const gps = z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

/**
 * Start a statement: on an existing incident case, or by plate (attaches to
 * the plate's open incident case, else opens one). `clientReportId` makes a
 * mobile retry return the same draft.
 */
export const reportCreateSchema = z.strictObject({
  caseId: optionalText(100),
  vehicleNo: plate.optional(),
  clientReportId: optionalText(100),
  form: sasDraftSchema.optional(),
  gps: gps.optional(),
}).refine(
  (r) => !!(r.caseId || r.vehicleNo || r.form?.accident?.vehicleNo),
  'Pick the case or the vehicle',
);
export type ReportCreateInput = z.input<typeof reportCreateSchema>;

export const reportUpdateSchema = z.strictObject({
  form: sasDraftSchema,
  expectedRevision: z.number().int().min(1).optional(),
  gps: gps.optional(),
  /** The phone's edit stamp (ms, increasing): a draft older than the newest applied one is ignored. */
  clientSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
});
export type ReportUpdateInput = z.input<typeof reportUpdateSchema>;

/** Whose NRIC an audited reveal opens. */
export const revealTargetSchema = z.discriminatedUnion('who', [
  z.strictObject({ who: z.literal('driver') }),
  z.strictObject({ who: z.enum(['thirdParty', 'passenger', 'injured']), id: personId }),
]);

export const revealRequestSchema = z.strictObject({
  target: revealTargetSchema,
  reason: z.string().trim().min(1).max(500),
});
export type RevealRequest = z.input<typeof revealRequestSchema>;
