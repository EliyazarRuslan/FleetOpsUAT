import { z } from 'zod';

/** Tier amounts the mobile form can send: $12 / $25 / $40 major job, $32 SRT. */
export const TIER_TOKENS = ['12', '25', '32', '40'] as const;
const TIER_MESSAGE = 'Major job claim must be a comma-separated list of 12, 25, 32 or 40';

const tokensOf = (csv: string): string[] => csv.split(',').map((t) => t.trim()).filter(Boolean);
const isTierToken = (t: string): t is (typeof TIER_TOKENS)[number] =>
  (TIER_TOKENS as readonly string[]).includes(t);

/** Sorted, de-duplicated tier CSV ("40,40" → "40"); empty → null; undefined keeps the target's. */
export function normaliseTierCsv(csv: string | null | undefined): string | null | undefined {
  if (csv === undefined) return undefined;
  if (csv === null) return null;
  const unique = [...new Set(tokensOf(csv))].sort((a, b) => Number(a) - Number(b));
  return unique.length > 0 ? unique.join(',') : null;
}

/** Body accepted by both the mobile and the web amend endpoints. */
export const amendSchema = z.object({
  numberOfDetail: z.number().int().min(1).max(20),
  majorJobClaim: z
    .string()
    .max(20)
    .refine((csv) => tokensOf(csv).every(isTierToken), { message: TIER_MESSAGE })
    .nullable()
    .optional(),
  remarks: z.string().max(2000).nullable().optional(),
  changeReason: z.string().trim().min(10, 'Reason must be at least 10 characters').max(500),
  clientReportId: z.string().uuid().optional(),
});
export type AmendBody = z.infer<typeof amendSchema>;
