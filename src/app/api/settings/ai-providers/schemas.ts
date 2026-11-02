import { z } from 'zod';
import { AI_PROVIDER_TYPES, AI_USAGES } from '@/server/ai/types';

/* Request schemas for Settings → AI Providers. `.strict()` rejects unknown
 * fields, so a client can never set capability flags or key columns. */

const oneLine = (max: number) =>
  z.string().trim().max(max).refine((s) => !/[\r\n\t]/.test(s), 'Must be one line');

export const providerSchema = z
  .object({
    name: oneLine(100).min(1, 'Name is required'),
    type: z.enum(AI_PROVIDER_TYPES),
    // Policy-checked server-side (hostPolicy), not here.
    endpoint: oneLine(400).optional().default(''),
    apiKey: z
      .string()
      .trim()
      .max(500, 'API key is too long')
      .regex(/^\S*$/, 'API key must have no spaces')
      .optional()
      .default(''),
    modelId: z.string().trim().regex(/^[^\s,]{1,200}$/, 'Model id: 1–200 characters, no spaces or commas'),
    displayAlias: oneLine(100)
      .optional()
      .transform((s) => (s ? s.replace(/\s+/g, ' ') : null)),
  })
  .strict();

export const updateProviderSchema = providerSchema
  .extend({ expectedRowVersion: z.base64().max(24) })
  .strict();

export const idParam = z.uuid().transform((s) => s.toLowerCase());
export const usageParam = z.enum(AI_USAGES);
export const assignmentSchema = z
  .object({ providerId: z.uuid().transform((s) => s.toLowerCase()).nullable() })
  .strict();
