import { z } from 'zod';

/**
 * Payload contracts for the Phase 2 Maximo → FleetOps push channels.
 *
 * Field names follow the Maximo object structures behind the existing
 * Pitstop integration (extsys GB_MX_PS), which the FleetOps channels clone:
 *   asset     — OS over ASSET (cf. MX_PS_ASSET)
 *   WO status — OS over WORKORDER (cf. GB_PS_MX_WO)
 *
 * Maximo JSON publish wraps the record in an envelope named after the object
 * structure; `unwrapMaximoEnvelope` normalises wrapped and flat payloads.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const maximoAssetSchema = z
  .object({
    assetnum: trimmed(50),
    siteid: trimmed(20),
    status: trimmed(30),
    description: z.string().trim().max(500).optional(),
    serialnum: z.string().trim().max(100).optional(),
    changedate: z.coerce.date().optional(),
    meamsgid: z.string().trim().max(100).optional(),
  })
  .passthrough();

export type MaximoAssetPayload = z.infer<typeof maximoAssetSchema>;

export const maximoWoStatusSchema = z
  .object({
    wonum: trimmed(50),
    siteid: trimmed(20),
    status: trimmed(30),
    statusdate: z.coerce.date().optional(),
    assetnum: z.string().trim().max(50).optional(),
    description: z.string().trim().max(500).optional(),
    /** FleetOps record id — WORKORDER.EXTERNALREFID carries our correlation key */
    externalrefid: z.string().trim().max(100).optional(),
    meamsgid: z.string().trim().max(100).optional(),
  })
  .passthrough();

export type MaximoWoStatusPayload = z.infer<typeof maximoWoStatusSchema>;

/**
 * Maximo JSON events arrive as `{ "GB_MX_FO_ASSET": { ...record } }` (or a
 * `Set`/list variant). Returns the inner record when a single-key envelope is
 * detected, otherwise the payload unchanged.
 */
export function unwrapMaximoEnvelope(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const entries = Object.entries(body as Record<string, unknown>);
  if (entries.length !== 1) return body;

  const [, inner] = entries[0];
  if (Array.isArray(inner)) return inner[0] ?? body;
  if (inner !== null && typeof inner === 'object') {
    // Handle one nested list level: { OSNAME: { OSROW: [ {...} ] } }
    const innerEntries = Object.entries(inner as Record<string, unknown>);
    if (innerEntries.length === 1 && Array.isArray(innerEntries[0][1])) {
      return (innerEntries[0][1] as unknown[])[0] ?? inner;
    }
    return inner;
  }
  return body;
}
