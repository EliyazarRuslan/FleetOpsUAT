// Higher Management report group — strategic volume, timing, fleet load and
// spend. Order here is the order the Reports page renders.
import type { ReportDef } from './types';
import { MANAGEMENT_VOLUME_REPORTS } from './defs/management-volume';
import { MANAGEMENT_SCOPE_REPORTS } from './defs/management-scope';
import { MANAGEMENT_FLEET_REPORTS } from './defs/management-fleet';
import { MANAGEMENT_REPLACEMENT_CHAIN_REPORTS } from './defs/management-replacements';
import { MANAGEMENT_MONEY_REPORTS } from './defs/management-money';

export const MANAGEMENT_REPORTS: ReportDef[] = [
  ...MANAGEMENT_VOLUME_REPORTS,
  ...MANAGEMENT_SCOPE_REPORTS,
  ...MANAGEMENT_FLEET_REPORTS,
  ...MANAGEMENT_REPLACEMENT_CHAIN_REPORTS,
  ...MANAGEMENT_MONEY_REPORTS,
];
