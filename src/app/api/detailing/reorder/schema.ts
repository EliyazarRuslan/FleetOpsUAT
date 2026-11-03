import { z } from 'zod';
import { isReorderableSlot, MAX_REORDER_IDS } from '@/lib/slotReorder';
import { LANE_SECTIONS, MAX_LANE_REORDER_IDS } from '@/lib/laneOrder';

// Body of PATCH /api/detailing/reorder — a timed slot (per date) or a
// cross-day section. A body naming `section` is the section form; anything
// else is validated as the original slot form, so its errors are unchanged.

const ID = z.string().trim().min(1).max(100);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');

const orderedIds = (max: number) =>
  z
    .array(ID)
    .min(1, 'orderedIds must list at least one job')
    .max(max, `orderedIds may list at most ${max} jobs`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each job may appear only once in orderedIds');

const movedInList = {
  check: (b: { orderedIds: string[]; movedId?: string }) => !b.movedId || b.orderedIds.includes(b.movedId),
  params: { message: 'movedId must be one of orderedIds', path: ['movedId'] },
};

const slotSchema = z
  .object({
    kind: z.literal('slot').default('slot'),
    date: DATE,
    slot: z.string().trim().refine(isReorderableSlot, 'Only the 09:30, 11:30 and 13:30 slots can be reordered'),
    orderedIds: orderedIds(MAX_REORDER_IDS),
    movedId: ID.optional(),
  })
  .refine(movedInList.check, movedInList.params);

const sectionSchema = z
  .object({
    kind: z.literal('section').default('section'),
    section: z.enum(LANE_SECTIONS, { message: `section must be one of ${LANE_SECTIONS.join(', ')}` }),
    date: DATE.optional(),
    orderedIds: orderedIds(MAX_LANE_REORDER_IDS),
    movedId: ID.optional(),
  })
  .refine(movedInList.check, movedInList.params);

export type SlotReorderBody = z.infer<typeof slotSchema>;
export type SectionReorderBody = z.infer<typeof sectionSchema>;
/** Discriminated on `kind` (set by the parser, never sent by the client). */
export type ReorderBody = SlotReorderBody | SectionReorderBody;

const isSectionBody = (raw: unknown): boolean =>
  typeof raw === 'object' && raw !== null && Object.hasOwn(raw, 'section');

/** Validate a raw body into the slot or section form. */
export function parseReorderBody(raw: unknown): { ok: true; body: ReorderBody } | { ok: false; error: string } {
  const parsed = isSectionBody(raw) ? sectionSchema.safeParse(raw) : slotSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' };
  return { ok: true, body: parsed.data };
}
