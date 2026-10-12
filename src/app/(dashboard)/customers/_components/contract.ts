import { isIsoDateString, sgDateString, todaySg } from '@/lib/sgTime';

/**
 * A contract date as a Singapore 'yyyy-MM-dd' key. DATE columns arrive either
 * as 'yyyy-MM-dd' or as local midnight serialised to UTC
 * ('2026-09-30T16:00:00.000Z' is 1 Oct in Singapore).
 */
export function contractDateKey(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (isIsoDateString(text)) return text;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : sgDateString(date);
}

/** True once the end date has passed (the end date itself still counts as active). */
export function isContractExpired(endDate: string | null | undefined, today: string = todaySg()): boolean {
  const key = contractDateKey(endDate);
  return key !== null && key < today;
}
