import type { TabItem } from '@/components/ui/tabs';

export interface FleetTab {
  id: string;
  label: string;
  /** Tone of the count chip when a count is supplied (alert tabs go red/amber). */
  countTone?: TabItem['countTone'];
}

export const FLEET_TABS: FleetTab[] = [
  { id: 'overdue-summary', label: 'Dashboard' },
  { id: 'cce-fleet-listing', label: 'CCE fleet listing' },
  { id: 'fleet-listing', label: 'Active fleet listing' },
  { id: 'idle-vehicle', label: 'Idle vehicles' },
  { id: 'lta-inspection', label: 'LTA inspection', countTone: 'warning' },
  { id: 'vep', label: 'VEP' },
  { id: 'obu', label: 'OBU' },
  { id: 'car-track', label: 'Car track' },
  { id: 'avp', label: 'AVP', countTone: 'warning' },
  { id: 'recalls', label: 'Recalls', countTone: 'danger' },
  { id: 'cce-assignment', label: 'CCE assignment' },
  { id: 'fmp-servicing', label: 'FMP / servicing' },
  { id: 'movement-history', label: 'Vehicle movement history' },
];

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
