// Direct Manager report group — the day-to-day board, driver performance and
// the exception queues. Order here is the order the Reports page renders.
import type { ReportDef } from './types';
import { MANAGER_OPS_REPORTS } from './defs/manager-ops';
import { MANAGER_DRIVER_REPORTS } from './defs/manager-drivers';
import { MANAGER_EXCEPTION_REPORTS } from './defs/manager-exceptions';
import { BACK_TO_BACK_REPORTS } from './defs/back-to-back';

export const MANAGER_REPORTS: ReportDef[] = [
  ...MANAGER_OPS_REPORTS,
  ...MANAGER_DRIVER_REPORTS,
  ...MANAGER_EXCEPTION_REPORTS,
  ...BACK_TO_BACK_REPORTS,
];
