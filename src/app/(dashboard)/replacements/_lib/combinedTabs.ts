import type { TabItem } from '@/components/ui/tabs';
import type { LocateTab } from '@/lib/vehicleLocate';

/**
 * Replacements module tabs: pool + availability registers + the shared
 * standby view. Ids are the `?tab=` values (kept stable for deep links);
 * labels are sentence case for this page.
 */
export const COMBINED_TABS: TabItem<LocateTab>[] = [
  { id: 'pool', label: 'Replacement pool' },
  { id: 'close-rental', label: 'Close rental' },
  { id: 'available', label: 'Available / ST / TD / Workshop' },
  { id: 'loust', label: 'LOUST' },
  { id: 'long-term', label: 'Long term' },
  { id: 'standby', label: 'Standby' },
];
