// Global record search — orchestrator for GET /api/search.
//
// Permission first, SQL second: an entity the user may not view is never
// queried at all (skip, don't filter). Entities run in parallel and settle
// independently; a failed one is logged and reported in `failed[]` without
// its error text.
import type { AuthUser } from '@/types/auth';
import {
  SEARCH_ENTITIES, SEARCH_ENTITY_LABEL, type SearchEntity, type SearchGroup,
} from '@/lib/search/constants';
import { resolveSearchAccess, type SearchAccess } from './access';
import { searchVehicles } from './vehicles';
import { searchJobs } from './jobs';
import { searchCustomers } from './customers';
import type { EntityResult } from './types';

export interface SearchOutcome {
  groups: SearchGroup[];
  failed: SearchEntity[];
  /** How many entities the user was permitted to search. */
  attempted: number;
}

const RUNNERS: Record<SearchEntity, (term: string, take: number, access: SearchAccess) => Promise<EntityResult>> = {
  vehicle: searchVehicles,
  job: (term, take) => searchJobs(term, take),
  customer: (term, take) => searchCustomers(term, take),
};

export async function runSearch(user: AuthUser, term: string, take: number): Promise<SearchOutcome> {
  const access = await resolveSearchAccess(user);
  const permitted = SEARCH_ENTITIES.filter((e) => access[e]);
  const settled = await Promise.allSettled(permitted.map((e) => RUNNERS[e](term, take, access)));

  const groups: SearchGroup[] = [];
  const failed: SearchEntity[] = [];
  settled.forEach((s, i) => {
    const entity = permitted[i];
    if (s.status === 'rejected') {
      console.error(`[search] ${entity} failed:`, s.reason);
      failed.push(entity);
      return;
    }
    if (s.value.hits.length === 0) return;
    groups.push({ entity, label: SEARCH_ENTITY_LABEL[entity], hits: s.value.hits, truncated: s.value.truncated });
  });
  return { groups, failed, attempted: permitted.length };
}
