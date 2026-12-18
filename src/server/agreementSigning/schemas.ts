import { z } from 'zod';
import type { Box } from './defaultBox';

const id = z.string().trim().min(1).max(100);
/** A device-minted photo id: it becomes part of a storage key, so only safe characters (photos/storageKey.ts SAFE_ID). */
const photoId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Invalid signature photo id');
const documentRef = {
  signingId: id,
  originalSha256: z.string().regex(/^[0-9a-f]{64}$/i).toLowerCase(),
};
const printable = /^[\x20-\x7E\xA0-\xFF]*$/;
const pdfField = z.string().regex(printable, "Use English letters for the name (other scripts can't be printed on the PDF yet).")
  .trim().max(100);
const signature = {
  ...documentRef,
  clientSignId: id,
  signatureClientPhotoId: photoId,
  name: pdfField.min(1),
  designation: pdfField.default(''),
  agreed: z.literal(true),
  signedAt: z.iso.datetime({ offset: true }),
};

export const signBodySchema = z.discriminatedUnion('noNric', [
  z.strictObject({ ...signature, noNric: z.literal(false).optional(), nricLast4: z.string().regex(/^[0-9]{3}[A-Z]$/) }),
  z.strictObject({ ...signature, noNric: z.literal(true), idNote: z.string().trim().min(1).max(40) }),
]);

export const unableBodySchema = z.object({
  ...documentRef,
  clientId: id,
  reason: z.enum(['customer_refused', 'signatory_absent', 'other']),
  note: z.string().trim().max(300).optional(),
}).refine(body => body.reason !== 'other' || !!body.note, {
  path: ['note'], message: 'Enter a note for Other.',
});

const coordinate = z.number().nonnegative().max(100_000);
const dimension = z.number().positive().max(100_000);
const box: z.ZodType<Box> = z.object({
  x: coordinate, y: coordinate, w: dimension, h: dimension,
});

export const confirmBodySchema = z.object({ signPage: z.number().int().min(1), box });
export const voidBodySchema = z.object({ reason: z.string().trim().min(3).max(300) });
