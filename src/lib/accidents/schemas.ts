/**
 * Boundary schemas for accident cases, status changes, attachments and report
 * voiding (spec 2026-10-23 §3). The SAS form itself lives in ./sasForm.ts and
 * cost lines in ./costs.ts.
 */
import { z } from 'zod';
import { httpsUrl, isoDateTime, plate, uploadUrl } from './sasFields';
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
