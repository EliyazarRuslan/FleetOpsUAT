/**
 * Field primitives for the SAS (Singapore Accident Statement) form schemas.
 * Each builder takes the mode: 'sign' = strict (required, fully valid),
 * 'draft' = lenient (optional, blank allowed, still typed and bounded) so the
 * 800 ms autosave never fails on a half-typed field.
 */
import { z } from 'zod';
import { isValidNric, normalizeNric } from '@/lib/pii/nric';
import { isValidVehiclePlate, normalizeVehiclePlate } from '@/lib/vehiclePlate';

export type SasMode = 'draft' | 'sign';

/** Stored-file guard (AGENTS.md: stored URLs must match ^/uploads/). */
export const uploadUrl = z.string().trim().max(500)
  .regex(/^\/uploads\/[A-Za-z0-9/_.-]+$/, 'Must be an uploaded file')
  .refine((v) => !v.includes('..'), 'Must be an uploaded file');

const isRealDate = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd').refine(isRealDate, 'Not a real date');
export const isoDateTime = z.iso.datetime({ offset: true });
export const phone = z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, 'Enter a phone number');
export const httpsUrl = z.url({ protocol: /^https$/ }).max(500);
export const plate = z.string().max(20).transform(normalizeVehiclePlate)
  .refine(isValidVehiclePlate, 'Enter a valid vehicle plate, e.g. SBA1234A');
export const personId = z.string().trim().min(1).max(64);

export type Need<M extends SasMode, T extends z.ZodType> = M extends 'sign' ? T : z.ZodOptional<T>;
type Blankable<T extends z.ZodType> = z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<''>, T]>>;

/** Required when signing; optional in a draft. */
export function need<M extends SasMode, T extends z.ZodType>(mode: M, schema: T): Need<M, T> {
  return (mode === 'sign' ? schema : schema.optional()) as Need<M, T>;
}

/** A string field: required + valid when signing; blank or valid in a draft. */
export function str<M extends SasMode, T extends z.ZodType<string>>(mode: M, schema: T): M extends 'sign' ? T : Blankable<T> {
  return (mode === 'sign' ? schema : z.union([z.literal(''), schema]).optional()) as M extends 'sign' ? T : Blankable<T>;
}

/** Optional in both modes, blank allowed. */
export function optional<T extends z.ZodType<string, string>>(schema: T): Blankable<T> {
  return z.union([z.literal(''), schema]).optional();
}

export const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * NRIC / FIN as typed. A draft keeps any partial value (letters/digits only);
 * signing requires a valid checksum when `required`, else blank or valid.
 * The server encrypts it before storage and only ever returns it masked.
 */
type Nric = z.ZodType<string, string>;
export function nricField<M extends SasMode>(mode: M, required: true): M extends 'sign' ? Nric : z.ZodOptional<Nric>;
export function nricField(mode: SasMode, required: false): z.ZodOptional<Nric>;
export function nricField(mode: SasMode, required: boolean): Nric | z.ZodOptional<Nric> {
  const typed = z.string().max(20).transform(normalizeNric);
  if (mode === 'draft') return typed.pipe(z.string().regex(/^[A-Z0-9]{0,9}$/, 'Letters and digits only')).optional();
  const valid = typed.refine((v) => (!required && v === '') || isValidNric(v), 'Enter a valid NRIC / FIN');
  return required ? valid : valid.optional();
}
