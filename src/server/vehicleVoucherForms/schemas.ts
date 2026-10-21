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

export const signVoucherSchema = z.object({
  slotKey: z.string().min(1).max(80),
  name: z.string().min(1).max(200),
  url: uploadPath,
});

/** Route params carry the id as a string; reject anything not a positive int. */
export function parseVoucherId(raw: string): number | null {
  if (!/^\d{1,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}
