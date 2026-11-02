import { addDaysIso } from '@/lib/sgTime';
import { dateRange, dayOfWeek, dutyWeekStart, monthRange } from '@/lib/breakdownRoster/rotation';
import type { RosterCrewMember, RosterDay, RosterDayInput } from '@/lib/breakdownRoster/types';
import type { RosterMonthData } from './rosterTypes';

export type RowTone = 'weekday' | 'weekend' | 'holiday';

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Wed 2 Sep" for a yyyy-mm-dd string, no timezone drift. */
export function fmtShortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${DAYS_SHORT[dayOfWeek(iso)]} ${d} ${MONTHS_SHORT[m - 1]}`;
}

/** Holiday beats weekend; Sat/Sun are the weekend tint; everything else is plain. */
export function rowTone(date: string, holidays: ReadonlySet<string>): RowTone {
  if (holidays.has(date)) return 'holiday';
  const dow = dayOfWeek(date);
  return dow === 0 || dow === 6 ? 'weekend' : 'weekday';
}

/** "Duty week · Wed 2 Sep – Tue 8 Sep" for any date inside that duty week. */
export function weekDividerLabel(date: string): string {
  const start = dutyWeekStart(date);
  return `Duty week · ${fmtShortDate(start)} – ${fmtShortDate(addDaysIso(start, 6))}`;
}

export interface RosterRowVm {
  date: string;
  dayName: string;
  dayNum: string;
  tone: RowTone;
  isToday: boolean;
  /** A Wednesday, or the first date of the month, opens a duty-week band. */
  dividerLabel: string | null;
  day: RosterDay | null;
}

interface BuildRowsArgs {
  month: string;
  days: readonly RosterDay[];
  holidays: ReadonlySet<string>;
  today: string;
}

/** One row per calendar date of the month, whether or not the DB has a row for it. */
export function buildRows({ month, days, holidays, today }: BuildRowsArgs): RosterRowVm[] {
  const { from, to } = monthRange(month);
  const byDate = new Map(days.map((d) => [d.date, d]));
  return dateRange(from, to).map((date) => {
    const isWednesday = dayOfWeek(date) === 3;
    return {
      date,
      dayName: DAYS_SHORT[dayOfWeek(date)],
      dayNum: date.slice(8),
      tone: rowTone(date, holidays),
      isToday: date === today,
      dividerLabel: isWednesday || date === from ? weekDividerLabel(date) : null,
      day: byDate.get(date) ?? null,
    };
  });
}

export function blankDay(date: string): RosterDay {
  return { date, main: null, standby2: null, standby3: null, remarks: null, source: 'PLAN' };
}

/** '' from a Select / cleared input means "no one" / "no remark". */
function nullable(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** Full PUT payload for one date: the cached row with the staged fields laid over it. */
export function toDayInput(date: string, day: RosterDay | undefined, fields: Record<string, string>): RosterDayInput {
  const base = day ?? blankDay(date);
  const merged = { ...base, ...fields };
  return {
    date,
    main: nullable(merged.main),
    standby2: nullable(merged.standby2),
    standby3: nullable(merged.standby3),
    remarks: nullable(merged.remarks),
  };
}

/** Optimistic cache update — returns a new month payload with one field changed (row created if absent). */
export function applyDayEdit(
  data: RosterMonthData | undefined,
  date: string,
  field: string,
  value: string,
): RosterMonthData | undefined {
  if (!data) return data;
  const next = field === 'remarks' ? value : nullable(value);
  const exists = data.days.some((d) => d.date === date);
  const days = exists
    ? data.days.map((d) => (d.date === date ? { ...d, [field]: next } : d))
    : [...data.days, { ...blankDay(date), [field]: next }];
  return { ...data, days };
}

export interface SelectOption {
  label: string;
  value: string;
}

export const NONE_OPTION: SelectOption = { label: '— none —', value: '' };

/** Crew as Select options; an id not in the active crew still renders so a legacy row isn't shown blank. */
export function slotOptions(crew: readonly RosterCrewMember[], current: string | null): SelectOption[] {
  const options = [NONE_OPTION, ...crew.map((c) => ({ label: c.name, value: c.userId }))];
  if (current && !crew.some((c) => c.userId === current)) options.push({ label: `Unknown (${current})`, value: current });
  return options;
}

export function crewName(crew: readonly RosterCrewMember[], userId: string | null): string {
  if (!userId) return '';
  return crew.find((c) => c.userId === userId)?.name ?? `Unknown (${userId})`;
}

/** Every Wednesday of a yyyy-mm month. */
export function wednesdaysIn(month: string): string[] {
  const { from, to } = monthRange(month);
  return dateRange(from, to).filter((d) => dayOfWeek(d) === 3);
}

export type CrewOrder = [string, string, string];

/** Next duty week's order: Main ← Standby 2, Standby 2 ← Standby 3, Standby 3 ← Main. */
export function nextRotation([main, standby2, standby3]: CrewOrder): CrewOrder {
  return [standby2, standby3, main];
}

/** The latest Wednesday in `days` with all three slots filled, as [main, standby2, standby3]. */
export function lastWednesdayOrder(days: readonly RosterDay[]): CrewOrder | null {
  const wednesdays = days
    .filter((d) => dayOfWeek(d.date) === 3 && d.main && d.standby2 && d.standby3)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const last = wednesdays[0];
  return last ? [last.main as string, last.standby2 as string, last.standby3 as string] : null;
}

export interface GenerateForm {
  startWednesday: string;
  order: CrewOrder;
  overwrite: boolean;
}

/** Validation for the Generate-month dialog; null = submittable. */
export function generateFormError(form: GenerateForm): string | null {
  if (!form.startWednesday || dayOfWeek(form.startWednesday) !== 3) return 'Pick the Wednesday the order applies to.';
  if (form.order.some((id) => !id)) return 'Pick a crew member for every slot.';
  if (new Set(form.order).size !== 3) return 'The three slots must be different people.';
  return null;
}

/** Row styling derived from the view-model; kept out of the component so the JSX stays flat. */
export function rowClasses(row: RosterRowVm): string {
  const tint = row.tone === 'weekday' ? 'bg-surface-raised' : 'bg-[var(--color-cream)]';
  return `border-t border-[var(--color-warm-border)] ${tint} transition-colors hover:bg-[color-mix(in_srgb,var(--color-primary)_6%,var(--color-surface-raised))]`;
}
