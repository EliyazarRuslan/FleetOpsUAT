import type { TabItem } from '@/components/ui/tabs';
import type { PlannerView } from './types';

/** The three planner surfaces, in toggle order. */
export const VIEW_TABS: TabItem<PlannerView>[] = [
  { id: 'table', label: 'Table' },
  { id: 'kanban', label: 'Board' },
  { id: 'calendar', label: 'Calendar' },
];
