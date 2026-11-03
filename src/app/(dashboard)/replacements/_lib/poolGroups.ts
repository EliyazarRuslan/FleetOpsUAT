import { UNCATEGORISED } from '@/components/vehicle-availability/statusVocabulary';
import type { PoolGroup, ReplacementVehicle } from '../_components/poolTypes';

/**
 * Category bands for the pool table: managed categories seeded (so empty ones
 * still render), vehicles grouped by `category`, bands in the user's saved
 * order, vehicles without a category last under "Uncategorised".
 */
export function buildPoolGroups(
  vehicles: readonly ReplacementVehicle[],
  categoryNames: readonly string[],
  applyOrder: (names: string[]) => string[],
): PoolGroup[] {
  const map = new Map<string, ReplacementVehicle[]>(categoryNames.map((n) => [n, []]));
  for (const v of vehicles) {
    const key = v.category?.trim() || UNCATEGORISED;
    map.set(key, [...(map.get(key) ?? []), v]);
  }
  const ordered = applyOrder([...map.keys()].filter((n) => n !== UNCATEGORISED));
  const names = map.has(UNCATEGORISED) ? [...ordered, UNCATEGORISED] : ordered;
  return names.map((name) => [name, map.get(name) ?? []] as PoolGroup);
}
