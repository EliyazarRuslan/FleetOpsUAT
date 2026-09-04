/**
 * Breakdown Roster — shared DTOs (client + server). Source of truth for who is
 * Main / Standby 2 / Standby 3 each day, the duty-allowance rate card and the
 * monthly payout. Replaces the "Breakdown Rooster" workbook; see
 * docs/superpowers/specs/2026-09-04-breakdown-roster-design.md.
 */

export type RosterSlot = 1 | 2 | 3;
export const ROSTER_SLOTS: readonly RosterSlot[] = [1, 2, 3];
export const SLOT_LABEL: Readonly<Record<RosterSlot, string>> = { 1: 'Main', 2: 'Standby 2', 3: 'Standby 3' };
/** Short form used on chips: "No. 1 SRT". */
export const SLOT_SHORT: Readonly<Record<RosterSlot, string>> = { 1: 'No. 1', 2: 'No. 2', 3: 'No. 3' };

export type DayType = 'WEEKDAY' | 'SAT' | 'SUNPH';
export const DAY_TYPES: readonly DayType[] = ['WEEKDAY', 'SAT', 'SUNPH'];
export const DAY_TYPE_LABEL: Readonly<Record<DayType, string>> = { WEEKDAY: 'Mon–Fri', SAT: 'Sat', SUNPH: 'Sun / PH' };

/** One SRT crew member (mobile account holding the `srt` role). */
export interface RosterCrewMember {
  userId: string; // mobile_users.id
  name: string;
  email: string | null;
  active: boolean;
}

/** One calendar date on the roster. userIds are mobile_users.id. */
export interface RosterDay {
  date: string; // yyyy-mm-dd (SGT)
  main: string | null;
  standby2: string | null;
  standby3: string | null;
  remarks: string | null;
  source: 'PLAN' | 'IMPORT';
}

/** Client payload for PUT /api/breakdown-roster/days. */
export interface RosterDayInput {
  date: string;
  main: string | null;
  standby2: string | null;
  standby3: string | null;
  remarks: string | null;
}

export interface RosterRate {
  id: number;
  slot: RosterSlot;
  dayType: DayType;
  /** DECIMAL(12,2) SGD. */
  amount: number;
  effectiveFrom: string; // yyyy-mm-dd
  effectiveTo: string | null;
  /** Per-person override; null = applies to everyone in the slot. */
  userId: string | null;
  note: string | null;
}

export type RosterRateInput = Omit<RosterRate, 'id'> & { id?: number };

export interface RosterAdjustment {
  id: number;
  periodMonth: string; // yyyy-mm
  userId: string;
  amount: number; // signed SGD
  reason: string;
  createdBy: string | null;
  createdAt: string;
}

export interface PayoutCell {
  days: number;
  amount: number;
}

export interface PayoutRow {
  userId: string;
  name: string;
  /** cells[slot][dayType] */
  cells: Record<RosterSlot, Record<DayType, PayoutCell>>;
  dutyAmount: number;
  adjustments: number;
  total: number;
  /** Working-day counts across all slots (the workbook's bottom block). */
  workingDays: Record<DayType, number>;
}

export interface PayoutReport {
  month: string; // yyyy-mm (calendar month — the workbook used calendar months too)
  from: string; // inclusive yyyy-mm-dd
  to: string; // inclusive yyyy-mm-dd
  rows: PayoutRow[];
  /** Dates in the window with no roster row at all — flagged, not paid. */
  missingDates: string[];
}

/** Today's slots — what the Command Center "Roster" button and mobile header show. */
export interface RosterSlotsToday {
  date: string;
  dutyWeekStart: string; // the Wednesday this duty week began
  main: RosterCrewMember | null;
  standby2: RosterCrewMember | null;
  standby3: RosterCrewMember | null;
}
