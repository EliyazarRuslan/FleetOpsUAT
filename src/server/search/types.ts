import type { SearchHit } from '@/lib/search/constants';

/** One entity's ranked hits, at most `take`, plus whether more exist. */
export interface EntityResult {
  hits: SearchHit[];
  truncated: boolean;
}
