export interface FleetTab {
  id: string;
  label: string;
  badge?: string;
  badgeType?: 'count' | 'alert' | 'warn' | 'chart';
}

export const FLEET_TABS: FleetTab[] = [
  { id: 'fleet-listing', label: 'Fleet Listing', badge: '1,579', badgeType: 'count' },
  { id: 'lta-inspection', label: 'LTA Inspection', badgeType: 'warn' },
  { id: 'accidents', label: 'Accidents', badgeType: 'alert' },
  { id: 'vep', label: 'VEP', badgeType: 'count' },
  { id: 'obu', label: 'OBU', badgeType: 'count' },
  { id: 'my-vep', label: 'MY VEP', badgeType: 'count' },
  { id: 'vehicle-keys', label: 'Vehicle Keys', badgeType: 'count' },
  { id: 'car-track', label: 'Car Track', badgeType: 'count' },
  { id: 'avp', label: 'AVP', badgeType: 'warn' },
  { id: 'recalls', label: 'Recalls', badgeType: 'alert' },
  { id: 'cce-assignment', label: 'CCE Assignment', badgeType: 'count' },
  { id: 'fmp-servicing', label: 'FMP / Servicing', badgeType: 'count' },
  { id: 'overdue-summary', label: 'OverDue Summary', badgeType: 'chart' },
];
