// Display helpers for vehicle checks — pure, so the table and drawer agree.
import { fmtNumber } from '@/lib/format/number';
import type { StatusTone } from '@/components/ui/StatusBadge';
import type { ConditionRole } from './types';

export const ROLE_LABEL: Record<ConditionRole, string> = {
  CHECK_OUT: 'Check-out',
  CHECK_IN: 'Check-in',
  CHECKLIST: 'Checklist',
};

/** Out = the vehicle leaving us (info); in / checklist read neutral — damage carries the colour. */
export const ROLE_TONE: Record<ConditionRole, StatusTone> = {
  CHECK_OUT: 'info',
  CHECK_IN: 'neutral',
  CHECKLIST: 'neutral',
};

/** "1 major · 2 minor new", or null when nothing new was found. */
export function newDamageText(m: { minor: number; major: number }): string | null {
  const parts = [m.major > 0 ? `${m.major} major` : '', m.minor > 0 ? `${m.minor} minor` : ''].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} new` : null;
}

/** "−2/8 fuel · 412 km" — only the parts that are known. */
export function comparisonText(c: { fuelShortfallEighths: number | null; kmDriven: number | null }): string | null {
  const parts: string[] = [];
  const fuel = c.fuelShortfallEighths;
  if (fuel != null && fuel !== 0) parts.push(`${fuel > 0 ? '−' : '+'}${Math.abs(fuel)}/8 fuel`);
  if (c.kmDriven != null) parts.push(`${fmtNumber(c.kmDriven)} km`);
  return parts.length ? parts.join(' · ') : null;
}

const FUEL = ['E', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'F'];

export function energyText(r: { energy: 'FUEL' | 'EV' | null; fuelEighths: number | null; batteryPct: number | null }): string {
  if (r.energy === 'EV' && r.batteryPct != null) return `${r.batteryPct}% battery`;
  if (r.energy === 'FUEL' && r.fuelEighths != null) return `${FUEL[Math.min(8, Math.max(0, r.fuelEighths))]} fuel`;
  return '—';
}

export function mapsHref(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
}

export const VIEW_LABEL: Record<string, string> = {
  TOP: 'Top', FRONT: 'Front', REAR: 'Rear', LEFT: 'Left', RIGHT: 'Right', INTERIOR: 'Interior',
};

export const DAMAGE_LABEL: Record<string, string> = {
  SCRATCH: 'Scratch', DENT: 'Dent', CRACK: 'Crack', CHIP: 'Chip', STAIN: 'Stain', TEAR: 'Tear', MISSING: 'Missing', OTHER: 'Other',
};

export const MARK_STATUS_LABEL: Record<string, string> = { NEW: 'New', PRE_EXISTING: 'Pre-existing', RESOLVED: 'Resolved' };

export type PinTone = 'major' | 'minor' | 'existing' | 'resolved';

export function pinToneOf(m: { status: string; severity: string }): PinTone {
  if (m.status === 'RESOLVED') return 'resolved';
  if (m.status === 'PRE_EXISTING') return 'existing';
  return m.severity === 'MAJOR' ? 'major' : 'minor';
}
