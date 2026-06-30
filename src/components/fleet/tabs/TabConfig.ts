export interface FleetTab {
  id: string;
  label: string;
  badge?: string;
  badgeType?: 'count' | 'alert' | 'warn' | 'chart';
}

export const FLEET_TABS: FleetTab[] = [
  { id: 'overdue-summary', label: 'Dashboard', badgeType: 'chart' },
  { id: 'cce-fleet-listing', label: 'CCE Fleet Listing', badgeType: 'count' },
  { id: 'fleet-listing', label: 'Active Fleet Listing', badgeType: 'count' },
  { id: 'idle-vehicle', label: 'IDLE Vehicle', badgeType: 'count' },
  { id: 'lta-inspection', label: 'LTA Inspection', badgeType: 'warn' },
  { id: 'vep', label: 'VEP', badgeType: 'count' },
  { id: 'obu', label: 'OBU', badgeType: 'count' },
  { id: 'car-track', label: 'Car Track', badgeType: 'count' },
  { id: 'avp', label: 'AVP', badgeType: 'warn' },
  { id: 'recalls', label: 'Recalls', badgeType: 'alert' },
  { id: 'cce-assignment', label: 'CCE Assignment', badgeType: 'count' },
  { id: 'fmp-servicing', label: 'FMP / Servicing', badgeType: 'count' },
  { id: 'movement-history', label: 'Vehicle Movement History', badgeType: 'count' },
];
