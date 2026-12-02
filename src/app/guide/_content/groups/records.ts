import type { GuideModule } from '../types';
import { BREAKDOWN_ROSTER } from '../modules/breakdown-roster';
import { CUSTOMERS } from '../modules/customers';
import { INCENTIVES } from '../modules/incentives';
import { JOB_COMPLETED } from '../modules/job-completed';
import { QUOTATIONS } from '../modules/quotations';
import { RECOVERY_COMPLETED } from '../modules/recovery-completed';
import { TRAFFIC } from '../modules/traffic';

/** Records, Team and Finance groups. */
export const RECORDS_MODULES: GuideModule[] = [
  JOB_COMPLETED,
  RECOVERY_COMPLETED,
  CUSTOMERS,
  BREAKDOWN_ROSTER,
  TRAFFIC,
  QUOTATIONS,
  INCENTIVES,
];
