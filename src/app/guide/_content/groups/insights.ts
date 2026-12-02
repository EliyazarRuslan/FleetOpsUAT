import type { GuideModule } from '../types';
import { ai } from '../modules/ai';
import { analytics } from '../modules/analytics';
import { dataLoad } from '../modules/data-load';
import { managementDashboard } from '../modules/management-dashboard';
import { reports } from '../modules/reports';
import { settings } from '../modules/settings';

/** Insights group plus the two admin modules (Data Load, Settings). */
export const INSIGHTS_MODULES: GuideModule[] = [managementDashboard, analytics, reports, ai, dataLoad, settings];
