'use client';

import type { DashTab } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import AccidentsTab from './AccidentsTab';
import CceTab from './CceTab';
import CrewTab from './CrewTab';
import DailyJobsTab from './DailyJobsTab';
import IncentivesTab from './IncentivesTab';

/**
 * One band's body. Split out of the page so TV mode can render any tab without
 * the page chrome around it — the cycler just calls this with the next key.
 */
export default function TabBody({ tab, state }: { tab: DashTab; state: DashState }) {
  const scoped = state.tab === tab ? state : { ...state, tab };
  if (tab === 'cce') return <CceTab state={scoped} />;
  if (tab === 'incentives') return <IncentivesTab state={scoped} />;
  if (tab === 'crew') return <CrewTab state={scoped} />;
  if (tab === 'accidents') return <AccidentsTab state={scoped} />;
  return <DailyJobsTab state={scoped} />;
}
