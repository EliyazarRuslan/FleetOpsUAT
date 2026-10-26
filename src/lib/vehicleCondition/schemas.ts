// Condition payload schemas (spec 2026-10-21 §5, §7). Pure: no I/O.
//
// NOTE for the save path (Task 1.5): marks must be merged/upserted by id, never
// delete-all + reinsert — fc_vehicle_condition_photos.mark_id is a NO ACTION FK,
// so deleting a mark that still has photos fails.
import { z } from 'zod';
import { stripControlChars } from '@/lib/text/sanitize';
import { DIAGRAM_VIEWS, DAMAGE_TYPES, SEVERITIES, MARK_STATUSES, PHOTO_KINDS, ENERGY_KINDS, GPS_STATUSES, type PhotoKind } from './types';

export const LIMITS = { MAX_MARKS: 60, MAX_PHOTOS: 40, MAX_WALKAROUND_PHOTOS: 8, NOTE_MAX: 300, REMARKS_MAX: 1000 } as const;

const uuid4 = z.uuid({ version: 'v4' });
const roundTo = (dp: number) => (n: number): number => Math.round(n * 10 ** dp) / 10 ** dp;
const cleanText = (s: string): string => stripControlChars(s).trim();
const cleanMultiline = (s: string): string => stripControlChars(s, { keepNewlines: true }).trim();

export const markInputSchema = z.strictObject({
  id: uuid4,
  view: z.enum(DIAGRAM_VIEWS),
  x: z.number().min(0).max(1).transform(roundTo(4)),
  y: z.number().min(0).max(1).transform(roundTo(4)),
  damageType: z.enum(DAMAGE_TYPES),
  severity: z.enum(SEVERITIES),
  note: z.string().max(LIMITS.NOTE_MAX).transform(cleanText).default(''),
  status: z.enum(MARK_STATUSES),
  baselineMarkId: uuid4.nullable().optional(),
});
export type MarkInput = z.infer<typeof markInputSchema>;

const gpsSchema = z
  .object({
    status: z.enum(GPS_STATUSES),
    lat: z.number().min(-90).max(90).transform(roundTo(6)).optional(),
    lng: z.number().min(-180).max(180).transform(roundTo(6)).optional(),
    accuracyM: z.number().min(0).max(100_000).transform(Math.round).optional(),
  })
  .refine((g) => g.status !== 'OK' || (g.lat !== undefined && g.lng !== undefined), {
    message: 'lat and lng are required when GPS status is OK',
    path: ['lat'],
  });

export const conditionInputSchema = z
  .strictObject({
    id: uuid4,
    odometerKm: z.number().int().min(0).max(2_000_000).nullable(),
    energy: z.enum(ENERGY_KINDS).nullable(),
    fuelEighths: z.number().int().min(0).max(8).nullable(),
    batteryPct: z.number().int().min(0).max(100).nullable(),
    cleanliness: z.enum(['CLEAN', 'ACCEPTABLE', 'DIRTY']).nullable().optional(),
    remarks: z.string().max(LIMITS.REMARKS_MAX).transform(cleanMultiline),
    gps: gpsSchema,
    capturedAt: z.iso.datetime(),
    marks: z.array(markInputSchema).max(LIMITS.MAX_MARKS),
  })
  .refine((c) => new Set(c.marks.map((m) => m.id)).size === c.marks.length, {
    message: 'Duplicate mark ids',
    path: ['marks'],
  })
  .refine((c) => c.energy !== null || (c.fuelEighths === null && c.batteryPct === null), {
    message: 'fuelEighths and batteryPct must be null when energy is not set',
    path: ['energy'],
  })
  .refine((c) => c.energy !== 'FUEL' || c.batteryPct === null, {
    message: 'batteryPct must be null for FUEL vehicles',
    path: ['batteryPct'],
  })
  .refine((c) => c.energy !== 'EV' || c.fuelEighths === null, {
    message: 'fuelEighths must be null for EV vehicles',
    path: ['fuelEighths'],
  });
export type ConditionInput = z.infer<typeof conditionInputSchema>;

/** Ids of MAJOR NEW marks that have no photo (spec: a MAJOR mark needs >=1 photo). */
export function marksMissingPhotos(
  marks: ReadonlyArray<Pick<MarkInput, 'id' | 'severity' | 'status'>>,
  photoMarkIds: ReadonlySet<string>,
): string[] {
  return marks
    .filter((m) => m.severity === 'MAJOR' && m.status === 'NEW' && !photoMarkIds.has(m.id))
    .map((m) => m.id);
}

export const photoInputSchema = z.strictObject({
  id: uuid4,
  conditionId: uuid4,
  markId: uuid4.nullable().optional(),
  kind: z.enum(PHOTO_KINDS),
  angle: z.string().max(30).transform(cleanText).optional(),
  takenAt: z.iso.datetime().optional(),
});
export type PhotoInput = z.infer<typeof photoInputSchema>;

/**
 * Which photos a new photo of `kind` is counted with, and the cap. With the
 * walk-around set on (damage billing), WALKAROUND photos have their own
 * budget of 8 (one per angle) and never eat the 40 mark / other photos;
 * otherwise every kind shares one budget of 40 (unchanged).
 */
export interface PhotoBudget {
  max: number;
  scope: 'ALL' | 'WALKAROUND' | 'NOT_WALKAROUND';
}

export function photoBudget(kind: PhotoKind, separateWalkaround: boolean): PhotoBudget {
  if (!separateWalkaround) return { max: LIMITS.MAX_PHOTOS, scope: 'ALL' };
  return kind === 'WALKAROUND'
    ? { max: LIMITS.MAX_WALKAROUND_PHOTOS, scope: 'WALKAROUND' }
    : { max: LIMITS.MAX_PHOTOS, scope: 'NOT_WALKAROUND' };
}

/** True when `count` photos in one budget stay within it (default: the shared 40). */
export const withinPhotoLimit = (count: number, budget: PhotoBudget = photoBudget('MARK', false)): boolean =>
  count <= budget.max;

/** Throws when a budget would hold more than its cap. */
export function assertPhotoLimit(count: number, budget: PhotoBudget = photoBudget('MARK', false)): void {
  if (!withinPhotoLimit(count, budget)) throw new Error(`Too many photos (max ${budget.max})`);
}
