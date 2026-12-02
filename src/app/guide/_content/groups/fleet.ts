import type { GuideModule } from '../types';
import { fleet } from '../modules/fleet';
import { replacements } from '../modules/replacements';
import { maintenance } from '../modules/maintenance';
import { vehicleHistory } from '../modules/vehicle-history';
import { vehicleChecks } from '../modules/vehicle-checks';
import { utilization } from '../modules/utilization';

export const FLEET_MODULES: GuideModule[] = [fleet, replacements, maintenance, vehicleHistory, vehicleChecks, utilization];
