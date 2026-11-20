// Maximo work-order sync switches (spec 2026-11-20 §4.1). Server only: these read
// private env vars. Every function reads process.env on each call (no caching).
import { TENANT } from '@/lib/tenant';

export type MaximoSyncMode = 'off' | 'mock' | 'live';

/** Owner approved the blank-only backfill of the quotation work-order number on 2026-11-20 (spec §8.1). */
export const BACKFILL_QUOTATION_WO_NUM = true;

const START_AT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;
const SITE_ID = /^[A-Z0-9_-]{1,12}$/;
const MAX_VENDOR_ID_LENGTH = 100;

function csv(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function maximoSyncMode(): MaximoSyncMode {
  const raw = (process.env.MAXIMO_SYNC_MODE ?? '').trim().toLowerCase();
  return raw === 'mock' || raw === 'live' ? raw : 'off';
}

/** A real calendar date and time (no 30 February, no 25:00). */
function isRealDateTime(year: number, month: number, day: number, hour: number, minute: number, second: number): boolean {
  if (hour > 23 || minute > 59 || second > 59) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Singapore wall time, padded to full seconds (`YYYY-MM-DDTHH:mm:ss`); null when unset or not a real date. */
export function maximoSyncStartAt(): string | null {
  const match = START_AT.exec((process.env.MAXIMO_SYNC_START_AT ?? '').trim());
  if (!match) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = match;
  if (!isRealDateTime(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s))) return null;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

export function maximoSiteIds(): readonly string[] {
  const valid = csv(process.env.MAXIMO_SITE_IDS)
    .map((id) => id.toUpperCase())
    .filter((id) => SITE_ID.test(id));
  return valid.length > 0 ? valid : [TENANT.code];
}

export function maximoPilotVendorIds(): readonly string[] {
  return csv(process.env.MAXIMO_SYNC_PILOT_VENDOR_IDS).filter((id) => id.length <= MAX_VENDOR_ID_LENGTH);
}

export function maximoAlertEmails(): readonly string[] {
  return csv(process.env.MAXIMO_ALERT_EMAILS).filter((email) => email.split('@').length === 2);
}
