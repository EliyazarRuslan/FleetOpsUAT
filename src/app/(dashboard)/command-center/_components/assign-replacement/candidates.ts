import { useMemo } from 'react';
import { useCoverLoads } from '@/hooks/useCoverLoads';
import { ON_COVER_STATUSES, type AvailabilityVehicle, type Candidate, type PoolVehicle } from './types';

/** Pool / availability statuses a CCE may assign as replacement. */
export const ASSIGNABLE_STATUSES = new Set(['Available', 'Interim']);

export const isAssignable = (status: string | null): boolean =>
  status != null && ASSIGNABLE_STATUSES.has(status);

export const toPoolCandidate = (v: PoolVehicle): Candidate => ({
  key: `pool-${v.id}`,
  source: 'pool',
  assignId: v.id,
  vehicle: v.vehicle,
  makeModel: v.makeModel,
  colour: v.colour,
  tag: v.allocation,
  location: v.carParkLocation || v.location,
  ord: v.ord,
  badge: v.status || 'Available',
});

export const toAvailCandidate = (v: AvailabilityVehicle): Candidate => ({
  key: `avail-${v.id}`,
  source: 'availability',
  assignId: v.id,
  vehicle: v.vehicleNo,
  makeModel: v.makeModel,
  colour: v.colour,
  tag: v.category,
  location: v.carParkLocation || v.location,
  ord: v.ordDate,
  badge: v.status || 'Available',
});

/** LOUST tab of the Vehicle Availability register — same row shape and
 *  assign path (by register id); a distinct key so a plate can't collide. */
export const toLoustCandidate = (v: AvailabilityVehicle): Candidate => ({
  ...toAvailCandidate(v),
  key: `loust-${v.id}`,
});

export const toLtCandidate = (v: AvailabilityVehicle): Candidate => ({
  key: `lt-${v.id}`,
  source: 'availability',
  assignId: v.id,
  vehicle: v.vehicleNo,
  makeModel: v.makeModel,
  colour: v.colour,
  tag: v.category,
  location: v.carParkLocation || v.location,
  ord: v.ordDate,
  badge: v.status || 'LT',
  company: v.company,
  contractEnd: v.contractEndDate,
});

const toOnCoverPoolCandidate = (v: PoolVehicle): Candidate => ({
  ...toPoolCandidate(v),
  key: `cover-pool-${v.id}`,
  badge: v.status || 'Replacement',
});

const isOnCover = (status: string | null): boolean =>
  status != null && (ON_COVER_STATUSES as readonly string[]).includes(status);

/**
 * Vehicles already out on cover, from both registers, deduped by plate (a
 * plate can sit in the pool AND the availability register) and tagged with
 * the roots each one currently holds — so VEH12, out for Veh 1, can be
 * picked for Veh 2 as well.
 */
export function useOnCoverCandidates(poolOut: PoolVehicle[], availAll: AvailabilityVehicle[]): Candidate[] {
  const base = useMemo(() => {
    const seen = new Set<string>();
    const rows: Candidate[] = [];
    for (const c of [
      ...poolOut.map(toOnCoverPoolCandidate),
      ...availAll.filter((v) => isOnCover(v.status)).map((v) => ({ ...toAvailCandidate(v), key: `cover-avail-${v.id}` })),
    ]) {
      const plate = (c.vehicle ?? '').trim().toUpperCase();
      if (!plate || seen.has(plate)) continue;
      seen.add(plate);
      rows.push(c);
    }
    return rows.sort((a, b) => (a.vehicle ?? '').localeCompare(b.vehicle ?? ''));
  }, [poolOut, availAll]);
  const plates = useMemo(() => base.map((c) => c.vehicle), [base]);
  const loads = useCoverLoads(plates);
  return useMemo(
    () => base.map((c) => ({ ...c, coverLoad: loads.get((c.vehicle ?? '').trim().toUpperCase()) })),
    [base, loads],
  );
}
