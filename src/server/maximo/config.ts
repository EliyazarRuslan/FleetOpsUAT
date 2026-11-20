// Maximo work-order sync switches (spec 2026-11-20 §4.1). Server only: these read
// private env vars. Every function reads process.env on each call (no caching).
import { TENANT } from '@/lib/tenant';

export type MaximoSyncMode = 'off' | 'mock' | 'live';

/** Owner approved the blank-only backfill of the quotation work-order number on 2026-11-20 (spec §8.1). */
export const BACKFILL_QUOTATION_WO_NUM = true;

const START_AT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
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

export function maximoSyncStartAt(): string | null {
  const raw = (process.env.MAXIMO_SYNC_START_AT ?? '').trim();
  return START_AT.test(raw) ? raw : null;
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
