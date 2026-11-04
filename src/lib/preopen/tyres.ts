/**
 * Pre-open tyre rules (spec 2026-11-02 §3, Stage 1 tyres). Pure: no I/O and no
 * clock reads — callers pass `now`. Shared by the mobile tyre grid and sign gate
 * and by server-side action derivation.
 *
 * Flags are advisory: blank or malformed values raise none (the sign gate owns
 * format checks).
 */
import type { VoucherFieldValue } from '@/lib/vehicleVouchers/types';
import { LEGAL_TREAD_MM } from './types';

export const ROAD_WHEELS = ['FL', 'FR', 'RL', 'RR'] as const;
export const ALL_WHEELS = [...ROAD_WHEELS, 'SP'] as const;
export type Wheel = (typeof ALL_WHEELS)[number];

export const WHEEL_LABEL: Readonly<Record<Wheel, string>> = {
  FL: 'Front left',
  FR: 'Front right',
  RL: 'Rear left',
  RR: 'Rear right',
  SP: 'Spare',
};

/** Fixed output order of `tyreFlags`. LEGAL and REPLACE_SOON never both appear. */
export const TYRE_FLAGS = ['AGE', 'LEGAL', 'REPLACE_SOON', 'SIDEWALL'] as const;
export type TyreFlag = (typeof TYRE_FLAGS)[number];

export interface DotDate {
  week: number;
  year: number;
}

export interface TyreReading {
  dot?: VoucherFieldValue;
  tread?: VoucherFieldValue;
  sidewall?: VoucherFieldValue;
}

export interface TyreFlagSettings {
  now: Date;
  maxAgeYears: number;
  replaceMm: number;
}

const DOT_PATTERN = /^(\d{2})(\d{2})$/;
const MAX_ISO_WEEK = 53;
const DAY_MS = 86_400_000;
const YEAR_MS = 365.2425 * DAY_MS;
const SIDEWALL_DAMAGED = 'DAMAGED';

/** Monday (00:00 UTC) of ISO week `week` of `year`. Week 1 contains 4 January. */
function isoWeekMonday({ week, year }: DotDate): number {
  const jan4 = Date.UTC(year, 0, 4);
  const mondayOffset = (new Date(jan4).getUTCDay() + 6) % 7;
  return jan4 - mondayOffset * DAY_MS + (week - 1) * 7 * DAY_MS;
}

function asText(value: VoucherFieldValue | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** A finite number, or null when blank or non-numeric. */
function asNumber(value: VoucherFieldValue | undefined): number | null {
  const text = asText(value);
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse a 4-digit DOT date code `WWYY` (ISO week, 20YY year). Returns null for
 * anything else, and — when `now` is given — for a week that has not started yet.
 */
export function parseDot(value: string, now?: Date): DotDate | null {
  const m = DOT_PATTERN.exec(value.trim());
  if (!m) return null;
  const dot = { week: Number(m[1]), year: 2000 + Number(m[2]) };
  if (dot.week < 1 || dot.week > MAX_ISO_WEEK) return null;
  if (now && isoWeekMonday(dot) > now.getTime()) return null;
  return dot;
}

/** Years (fractional) from the Monday of the DOT week to `now`; never negative. */
export function tyreAgeYears(dot: DotDate, now: Date): number {
  return Math.max(0, (now.getTime() - isoWeekMonday(dot)) / YEAR_MS);
}

function treadFlag(tread: number | null, replaceMm: number): TyreFlag | null {
  if (tread === null) return null;
  if (tread < LEGAL_TREAD_MM) return 'LEGAL';
  return tread < replaceMm ? 'REPLACE_SOON' : null;
}

/** Advisory flags for one tyre, in `TYRE_FLAGS` order. */
export function tyreFlags(reading: TyreReading, settings: TyreFlagSettings): TyreFlag[] {
  const dot = parseDot(asText(reading.dot), settings.now);
  const aged = dot !== null && tyreAgeYears(dot, settings.now) > settings.maxAgeYears;
  const tread = treadFlag(asNumber(reading.tread), settings.replaceMm);
  const damaged = asText(reading.sidewall).toUpperCase() === SIDEWALL_DAMAGED;
  return [aged ? 'AGE' : null, tread, damaged ? 'SIDEWALL' : null].filter(
    (flag): flag is TyreFlag => flag !== null,
  );
}
