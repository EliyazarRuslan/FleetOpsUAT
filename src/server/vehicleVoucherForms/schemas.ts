/**
 * Boundary validation for the voucher-form API. Every route parses its body
 * through these before anything reaches the store.
 */
import { z } from 'zod';

/** Stored-XSS guard: voucher assets render as <img src>/<a href> on the web. */
export const uploadPath = z
  .string()
  .max(500)
  .regex(/^\/(api\/)?uploads\//, 'URL must be an /uploads/ path');

/**
 * Values keyed `${sectionKey}.${fieldKey}` (plus `.detail` for selectDetail).
 * Kept flat and primitive — the template decides what each key means.
 */
export const formDataSchema = z.record(
  z.string().max(120),
  z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]),
);

/** Cap the serialized form so one voucher can't blow up the NVARCHAR(MAX) column. */
export const MAX_FORM_DATA_JSON = 60_000;

export const createVoucherSchema = z.object({
  voucherType: z.string().min(1).max(40),
  jobId: z.string().max(100).optional(),
  vehicleNumber: z.string().max(50).optional(),
  company: z.string().max(255).optional(),
  formData: formDataSchema,
});

export const updateVoucherSchema = z.object({
  formData: formDataSchema,
  /** Absent = autosave: older queued drafts on phones carry no mode and must stay lenient. */
  mode: z.enum(['autosave', 'strict']).optional(),
});

/**
 * A sign names its PNG either by `url` (live upload, must be the caller's own
 * key) or by `signatureClientPhotoId` (the photo may still be in the offline
 * queue — the server derives the URL itself). `clientSignatureId` makes a
 * replay idempotent.
 */
export const signVoucherSchema = z
  .object({
    slotKey: z.string().min(1).max(80),
    name: z.string().min(1).max(200),
    url: uploadPath.optional(),
    clientSignatureId: z.uuid().optional(),
    signatureClientPhotoId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/, 'Invalid signature photo id').optional(),
  })
  .refine((b) => b.url !== undefined || b.signatureClientPhotoId !== undefined, {
    message: 'A signature url or signatureClientPhotoId is required',
    path: ['url'],
  });

/**
 * Generate: a queued generate waits (409 SIGNATURE_PENDING) for signs still
 * syncing instead of failing. `expectSlots` names the slots the phone just
 * signed — the issue waits until every one of them is on the server.
 */
export const generateVoucherSchema = z.strictObject({
  awaitSignatures: z.boolean().optional(),
  expectSlots: z.array(z.string().min(1).max(60)).max(8).optional(),
});

/** Route params carry the id as a string; reject anything not a positive int. */
export function parseVoucherId(raw: string): number | null {
  if (!/^\d{1,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}
