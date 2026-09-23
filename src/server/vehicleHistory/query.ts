// Vehicle History — query validation.
//
// The timeline, summary, suggest and export routes all take the same handful
// of params, so they share one schema: a plate can't be valid for the page and
// invalid for the download of that same page.
import { z } from 'zod';
import type { VehicleEventType } from './types';
import { parseTypes } from './merge';

/** Plates are short; cap matches the tightest SQL bind (NVarChar(20) on
 *  replacement-chain queries). Charset blocks probe strings that used to
 *  reach TDS and spam `[vehicle-history] source … failed` logs. */
const vehicle = z
  .string()
  .trim()
  .min(1, 'vehicle is required')
  .max(20)
  .regex(/^[A-Za-z0-9-]+$/, 'vehicle must be a plate (letters, digits, hyphen)');

/** Accepts a full ISO timestamp or a plain yyyy-mm-dd — the cursor round-trips
 *  our own ISO output, but a hand-typed `since` shouldn't be rejected. */
const isoDate = z.string().trim().min(1).max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), 'must be an ISO date');

export const timelineQuerySchema = z.object({
  vehicle,
  since: isoDate.optional(),
  before: isoDate.optional(),
  /** CSV of VehicleEventType; unknown names are dropped by {@link parseTypes}. */
  types: z.string().trim().max(200).optional(),
});

export const summaryQuerySchema = z.object({ vehicle });

export const exportQuerySchema = z.object({
  vehicle,
  since: isoDate.optional(),
  before: isoDate.optional(),
  types: z.string().trim().max(200).optional(),
});

export const suggestQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(20)
    .regex(/^[A-Za-z0-9-]*$/, 'q must be a plate prefix')
    .default(''),
});

export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
export type ExportQuery = z.infer<typeof exportQuerySchema>;

/** Read a route's searchParams as the plain record the schemas expect. */
export function searchParamsRecord(params: URLSearchParams): Record<string, string> {
  return Object.fromEntries(params.entries());
}

export function typesOf(csv: string | undefined): VehicleEventType[] {
  return parseTypes(csv);
}
