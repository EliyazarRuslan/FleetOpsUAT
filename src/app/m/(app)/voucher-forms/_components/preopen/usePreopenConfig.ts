'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { DEFAULT_TREAD_REPLACE_MM, DEFAULT_TYRE_MAX_AGE_YEARS, LEGAL_TREAD_MM } from '@/lib/preopen/types';

/** What `GET /api/mobile/pre-open/config` serves (Task 2.3). */
const configSchema = z.object({
  tyreMaxAgeYears: z.number().finite().positive(),
  treadReplaceMm: z.number().finite().positive(),
  legalTreadMm: z.number().finite().positive(),
  schemaReady: z.boolean(),
});

export type PreopenConfig = z.infer<typeof configSchema>;

/**
 * Used while loading, offline, on any error and with the flag off: the default
 * thresholds, and the schema treated as not ready — so the picker never offers
 * the pre-open template on a guess (HARD RULE 4).
 */
export const PREOPEN_CONFIG_FALLBACK: PreopenConfig = Object.freeze({
  tyreMaxAgeYears: DEFAULT_TYRE_MAX_AGE_YEARS,
  treadReplaceMm: DEFAULT_TREAD_REPLACE_MM,
  legalTreadMm: LEGAL_TREAD_MM,
  schemaReady: false,
});

export const PREOPEN_CONFIG_QUERY_KEY = ['mobile-preopen-config'] as const;
export const PREOPEN_CONFIG_STALE_MS = 60 * 60 * 1000;

async function fetchPreopenConfig(signal: AbortSignal): Promise<PreopenConfig> {
  const parsed = configSchema.safeParse(await mobileApi.get<unknown>('/api/mobile/pre-open/config', signal));
  if (!parsed.success) throw new Error('Malformed pre-open config');
  return parsed.data;
}

/**
 * Pre-open tyre thresholds and the schema-ready signal for the phone. Disabled
 * (no request) while the browser pre-open flag is off.
 */
export function usePreopenConfig(): PreopenConfig {
  const { data } = useQuery<PreopenConfig, Error>({
    queryKey: PREOPEN_CONFIG_QUERY_KEY,
    queryFn: ({ signal }) => fetchPreopenConfig(signal),
    enabled: preopenQcEnabledInBrowserBundle(),
    staleTime: PREOPEN_CONFIG_STALE_MS,
    retry: (count, err) => {
      // 401 / 404 will not change on a retry: the session is gone, or the flag is off server-side.
      if (err instanceof MobileApiError && (err.status === 401 || err.status === 404)) return false;
      return count < 2;
    },
  });
  return data ?? PREOPEN_CONFIG_FALLBACK;
}
