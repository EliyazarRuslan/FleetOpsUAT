import { z } from 'zod';
import { MAX_DRAFT_ROWS } from '@/lib/aiJobs/draftRules';

/** Model-supplied text: coerced to string, trimmed, capped (never rejected for length). */
const text = (max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim().slice(0, max))
    .optional();

const replacement = z
  .unknown()
  .transform((v) => {
    const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return s === 'yes' || s === 'no' ? s : undefined;
  })
  .optional();

const rowSchema = z.object({
  plate: z.union([z.string(), z.number()]).transform((v) => String(v).trim().slice(0, 20)),
  date: text(20),
  lane: text(50),
  time: text(20),
  workshop: text(200),
  scope: text(200),
  replacement,
  replacementModel: text(200),
  replacementLocation: text(200),
  customerName: text(200),
  userEmail: text(200),
  remarks: text(500),
});

export type DraftInputRow = z.infer<typeof rowSchema>;

const inputSchema = z.object({ rows: z.array(rowSchema).min(1) });

/** The draft_jobs tool input, validated at the boundary; errors are plain text for the model. */
export function parseDraftInput(raw: unknown): { ok: true; rows: DraftInputRow[] } | { ok: false; error: string } {
  const rows = (raw as { rows?: unknown } | null)?.rows;
  if (Array.isArray(rows) && rows.length > MAX_DRAFT_ROWS) {
    return { ok: false, error: `Up to ${MAX_DRAFT_ROWS} jobs per message` };
  }
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: 'draft_jobs needs { rows: [{ plate, date, ... }] } with at least one row' };
  }
  return { ok: true, rows: parsed.data.rows };
}
