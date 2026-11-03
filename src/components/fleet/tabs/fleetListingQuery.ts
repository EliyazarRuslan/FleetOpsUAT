import type { SortState } from '../table/dataTableModel';

/** Which rows a listing tab shows: the IDLE tab, or CCE fleet listing (optionally assigned only). */
export type FleetListingVariant = 'cce' | 'idle';

export interface FleetScope {
  customer?: string;
  excludeCustomer?: string;
}

/**
 * "Assigned only" (customer ≠ IDLE). `?assigned=1/0` wins; otherwise it is on
 * for the retired `?tab=fleet-listing` (Active fleet listing) and off elsewhere.
 */
export function assignedOnly(tabParam: string | null, assignedParam: string | null): boolean {
  if (assignedParam === '1') return true;
  if (assignedParam === '0') return false;
  return tabParam === 'fleet-listing';
}

export function fleetScope(variant: FleetListingVariant, assigned: boolean): FleetScope {
  if (variant === 'idle') return { customer: 'IDLE' };
  return assigned ? { excludeCustomer: 'IDLE' } : {};
}

export interface FleetListInput {
  scope: FleetScope;
  q: string;
  type: string;
  svc: string;
  cceIs: string;
  sort: SortState;
  page: number;
  limit: number;
}

/** GET /api/fleet query string — empty filters are omitted. */
export function fleetListQuery({ scope, q, type, svc, cceIs, sort, page, limit }: FleetListInput): string {
  const entries: Array<[string, string | undefined]> = [
    ['customer', scope.customer],
    ['excludeCustomer', scope.excludeCustomer],
    ['q', q],
    ['type', type],
    ['svc', svc],
    ['cceIs', cceIs],
    ['sort', sort.key || undefined],
    ['dir', sort.key ? sort.dir : undefined],
    ['page', String(page)],
    ['limit', String(limit)],
  ];
  return new URLSearchParams(entries.filter((e): e is [string, string] => Boolean(e[1]))).toString();
}
