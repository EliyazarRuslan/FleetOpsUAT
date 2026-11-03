import type { TabItem } from '@/components/ui/tabs';

export interface FleetTab {
  id: string;
  label: string;
  /** Tone of the count chip when a count is supplied (alert tabs go red/amber). */
  countTone?: TabItem['countTone'];
  /**
   * Register tabs hide from the tab bar while they hold no rows (counts from
   * /api/fleet/tab-counts). Tabs whose only way to add a row is on the tab
   * itself (OBU "Add") stay visible so that action stays reachable.
   */
  hideWhenEmpty?: boolean;
}

export const FLEET_TABS: FleetTab[] = [
  { id: 'overdue-summary', label: 'Dashboard' },
  { id: 'cce-fleet-listing', label: 'CCE fleet listing' },
  { id: 'idle-vehicle', label: 'Idle vehicles' },
  { id: 'lta-inspection', label: 'LTA inspection', countTone: 'warning', hideWhenEmpty: true },
  { id: 'vep', label: 'VEP', hideWhenEmpty: true },
  { id: 'obu', label: 'OBU' },
  { id: 'car-track', label: 'Car track', hideWhenEmpty: true },
  { id: 'avp', label: 'AVP', countTone: 'warning', hideWhenEmpty: true },
  { id: 'recalls', label: 'Recalls', countTone: 'danger', hideWhenEmpty: true },
  { id: 'cce-assignment', label: 'CCE assignment', hideWhenEmpty: true },
  { id: 'fmp-servicing', label: 'FMP / servicing', hideWhenEmpty: true },
  { id: 'movement-history', label: 'Vehicle movement history' },
];

/**
 * Register tabs to drop from the tab bar because they hold no rows. Only a
 * known zero hides a tab (unknown = still loading, no permission, or the count
 * failed), and the selected tab always stays so an old link shows its empty state.
 */
export function emptyRegisterTabIds(counts: Readonly<Record<string, number>> | undefined, activeTab: string): string[] {
  if (!counts) return [];
  return FLEET_TABS
    .filter((t) => t.hideWhenEmpty && counts[t.id] === 0 && t.id !== activeTab)
    .map((t) => t.id);
}

/**
 * Tab items for the shared <Tabs>: drops tabs that live elsewhere for this
 * user (e.g. movement history → Vehicle History) and attaches any counts.
 */
export function fleetTabItems(hiddenTabIds: readonly string[] = [], counts: Record<string, number> = {}): TabItem[] {
  const hidden = new Set(hiddenTabIds);
  return FLEET_TABS
    .filter((t) => !hidden.has(t.id))
    .map((t) => ({ id: t.id, label: t.label, count: counts[t.id], countTone: t.countTone }));
}
