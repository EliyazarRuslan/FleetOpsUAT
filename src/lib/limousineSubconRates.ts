import { z } from 'zod';
import { accountMasterRateValuesSchema, type AccountMasterRateValues } from './limousineAccountRates';

/** An outside limousine company we subcontract jobs to (fc_limousine_subcons). */
export interface LimousineSubcon {
  id: string;
  name: string;
}

export const SUBCON_NAME_MAX = 200;

/** A subcon's rate sheet: what they charge us. Same shape as a Master contract
 *  minus Chauffeur rates — Normal / Peak matrices, Malaysia Disposal, Additional
 *  charges. Blank = not quoted (nothing falls back to General Rates). */
export type SubconRateValues = Omit<AccountMasterRateValues, 'chauffeur'>;

export const subconRateValuesSchema = accountMasterRateValuesSchema.omit({ chauffeur: true }) satisfies z.ZodType<SubconRateValues>;

/** Additional charges are keyed by the general row's code, or its id for rows
 *  the pricing does not read (user-added rows have no code). */
export const additionalChargeKey = (charge: { id: string; code: string | null }) => charge.code ?? charge.id;

/** Case- and space-insensitive name match, so "top  limo" finds "Top Limo". */
export const sameSubconName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
