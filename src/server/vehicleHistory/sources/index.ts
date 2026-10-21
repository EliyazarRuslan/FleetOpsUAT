// Vehicle History — the source registry.
//
// One entry per VehicleEventType. Adding a source is a one-line change here
// plus its file; the orchestrator, the type filter, the counts and the export
// all iterate this map, so nothing else needs to learn about it.
import type { VehicleEventType, VehicleHistorySource } from '../types';
import { detailingSource } from './detailing';
import { breakdownSource } from './breakdown';
import { workshopSource } from './workshop';
import { accidentSource } from './accident';
import { rentalSource } from './rental';
import { replacementChainSource } from './replacementChain';
import { washSource } from './wash';
import { inspectionSource } from './inspection';
import { ltaSource } from './lta';
import { editSource } from './edit';
import { conditionSource } from './condition';

export const SOURCES: Record<VehicleEventType, VehicleHistorySource> = {
  job: detailingSource,
  breakdown: breakdownSource,
  workshop: workshopSource,
  accident: accidentSource,
  rental: rentalSource,
  replacement: replacementChainSource,
  wash: washSource,
  inspection: inspectionSource,
  lta: ltaSource,
  edit: editSource,
  condition: conditionSource,
};

export function sourcesFor(types: readonly VehicleEventType[]): VehicleHistorySource[] {
  return types.map((t) => SOURCES[t]);
}
