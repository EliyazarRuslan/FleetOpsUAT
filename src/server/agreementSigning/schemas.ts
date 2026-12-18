import { z } from 'zod';
import type { Box } from './defaultBox';

const id = z.string().trim().min(1).max(100);
const documentRef = {
  signingId: id,
  originalSha256: z.string().regex(/^[0-9a-f]{64}$/i).toLowerCase(),
};
const printable = /^[\x20-\x7E\xA0-\xFF]*$/;
const pdfField = z.string().regex(printable, "Use English letters for the name (other scripts can't be printed on the PDF yet).")
  .max(100).trim();
const signature = {
  ...documentRef,
  clientSignId: id,
  signatureClientPhotoId: id,
  name: pdfField.min(1),
  designation: pdfField.default(''),
  agreed: z.literal(true),
  signedAt: z.iso.datetime({ offset: true }),
};

export const signBodySchema = z.discriminatedUnion('noNric', [
  z.strictObject({ ...signature, noNric: z.literal(false).optional(), nricLast4: z.string().regex(/^[0-9]{3}[A-Z]$/) }),
  z.strictObject({ ...signature, noNric: z.literal(true), idNote: z.string().regex(printable).max(40).trim().min(1) }),
]);

export const unableBodySchema = z.object({
  ...documentRef,
  clientId: id,
  reason: z.enum(['customer_refused', 'signatory_absent', 'other']),
  note: z.string().max(300).trim().optional(),
}).refine(body => body.reason !== 'other' || !!body.note, {
  path: ['note'], message: 'Enter a note for Other.',
});

const box: z.ZodType<Box> = z.object({
  x: z.number().nonnegative(), y: z.number().nonnegative(),
  w: z.number().positive(), h: z.number().positive(),
});

export const confirmBodySchema = z.object({ signPage: z.number().int().min(1), box });
export const voidBodySchema = z.object({ reason: z.string().max(300).trim().min(3) });
