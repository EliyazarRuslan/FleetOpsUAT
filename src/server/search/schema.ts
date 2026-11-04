import { z } from 'zod';
import {
  SEARCH_DEFAULT_LIMIT, SEARCH_MAX_CHARS, SEARCH_MAX_LIMIT, SEARCH_MIN_CHARS,
  normalizeSearchQuery,
} from '@/lib/search/constants';

export * from '@/lib/search/constants';

/** GET /api/search query. `q` is normalised before its length is checked. */
export const searchQuerySchema = z.object({
  q: z
    .string({ error: 'q is required' })
    .transform(normalizeSearchQuery)
    .pipe(
      z.string()
        .min(SEARCH_MIN_CHARS, `q must be at least ${SEARCH_MIN_CHARS} characters`)
        .max(SEARCH_MAX_CHARS, `q must be at most ${SEARCH_MAX_CHARS} characters`)
        .regex(/^[^\p{Cc}]*$/u, 'q contains control characters'),
    ),
  limit: z.coerce.number().int().min(1).max(SEARCH_MAX_LIMIT).default(SEARCH_DEFAULT_LIMIT),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
