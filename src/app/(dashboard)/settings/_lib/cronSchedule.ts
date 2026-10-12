/**
 * 5-field cron, read for people: a plain-English preview ("Every day at
 * 02:00") and the next run time. Pure and dependency-free so it can run in the
 * browser while the admin types; the server (node-cron) stays the authority on
 * validity when the schedule is saved.
 */

export interface CronFields {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  /** 0 = Sunday (7 folds into 0). */
  dow: Set<number>;
  domRestricted: boolean;
  dowRestricted: boolean;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface FieldSpec { min: number; max: number; names?: string[]; nameBase?: number }

const SPECS: FieldSpec[] = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12, names: MONTHS, nameBase: 1 },
  { min: 0, max: 7, names: DAYS, nameBase: 0 },
];

function toNumber(token: string, spec: FieldSpec): number | null {
  const named = spec.names?.indexOf(token.toUpperCase()) ?? -1;
  if (named >= 0) return named + (spec.nameBase ?? 0);
  if (!/^\d+$/.test(token)) return null;
  const n = Number(token);
  return n >= spec.min && n <= spec.max ? n : null;
}

/** One comma-separated part: `*`, `a`, `a-b`, each with an optional `/step`. */
function expandPart(part: string, spec: FieldSpec): number[] | null {
  const [range, stepText] = part.split('/');
  const step = stepText === undefined ? 1 : Number(stepText);
  if (!Number.isInteger(step) || step < 1) return null;
  let lo = spec.min;
  let hi = spec.max;
  if (range !== '*') {
    const [a, b] = range.split('-');
    const start = toNumber(a, spec);
    const end = b === undefined ? (stepText === undefined ? start : spec.max) : toNumber(b, spec);
    if (start === null || end === null || end < start) return null;
    lo = start;
    hi = end;
  }
  const out: number[] = [];
  for (let v = lo; v <= hi; v += step) out.push(v);
  return out;
}

function parseField(text: string, spec: FieldSpec): Set<number> | null {
  const values = new Set<number>();
  for (const part of text.split(',')) {
    const expanded = expandPart(part, spec);
    if (!expanded) return null;
    expanded.forEach((v) => values.add(v));
  }
  return values;
}

export function parseCron(expr: string): CronFields | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const sets = parts.map((p, i) => parseField(p, SPECS[i]));
  if (sets.some((s) => s === null)) return null;
  const [minute, hour, dom, month, dowRaw] = sets as Set<number>[];
  const dow = new Set([...dowRaw].map((d) => d % 7));
  return { minute, hour, dom, month, dow, domRestricted: parts[2] !== '*', dowRestricted: parts[4] !== '*' };
}

const pad = (n: number) => String(n).padStart(2, '0');

function joinWords(words: string[]): string {
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** "*\/n" step of a full range, or null. */
function everyStep(text: string): number | null {
  const m = /^\*\/(\d+)$/.exec(text);
  return m ? Number(m[1]) : null;
}

function describeDays(dowText: string, f: CronFields): string | null {
  if (dowText === '*') return 'Every day';
  const days = [...f.dow].sort((a, b) => a - b);
  if (days.join() === '1,2,3,4,5') return 'Every weekday';
  // Sunday reads last ("Saturday and Sunday"), the way people say it.
  const ordered = [...days.filter((d) => d !== 0), ...days.filter((d) => d === 0)];
  return `Every ${joinWords(ordered.map((d) => DAY_NAMES[d]))}`;
}

function describeSubDaily(m: string, h: string): string | null {
  if (m === '*' && h === '*') return 'Every minute';
  const minuteStep = everyStep(m);
  if (minuteStep && h === '*') return `Every ${minuteStep} minutes`;
  if (!/^\d+$/.test(m)) return null;
  if (h === '*') return `Every hour at :${pad(Number(m))}`;
  const hourStep = everyStep(h);
  return hourStep ? `Every ${hourStep} hours at :${pad(Number(m))}` : null;
}

/** Plain-English preview, "Custom schedule" for unusual shapes, null when invalid. */
export function describeCron(expr: string): string | null {
  const f = parseCron(expr);
  if (!f) return null;
  const [m, h, dom, month, dow] = expr.trim().split(/\s+/);
  if (dom === '*' && month === '*' && dow === '*') {
    const sub = describeSubDaily(m, h);
    if (sub) return sub;
  }
  if (!/^\d+$/.test(m) || !/^[\d,]+$/.test(h) || month !== '*') return 'Custom schedule';
  const times = joinWords([...f.hour].sort((a, b) => a - b).map((hr) => `${pad(hr)}:${pad(Number(m))}`));
  if (dom !== '*' && dow === '*' && /^\d+$/.test(dom)) return `On day ${dom} of every month at ${times}`;
  if (dom !== '*') return 'Custom schedule';
  return `${describeDays(dow, f)} at ${times}`;
}

/** Minutes east of UTC for `tz` at `at`, or null for an unknown zone. */
function tzOffsetMinutes(tz: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(at);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    return Math.round((wall - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
  } catch {
    return null;
  }
}

function dayMatches(f: CronFields, wall: Date): boolean {
  const dom = f.dom.has(wall.getUTCDate());
  const dow = f.dow.has(wall.getUTCDay());
  if (f.domRestricted && f.dowRestricted) return dom || dow;
  return dom && dow;
}

/** One search step on the wall clock: the minutes to skip, or 0 on a match. */
function skipFrom(f: CronFields, wall: Date): number {
  if (!f.month.has(wall.getUTCMonth() + 1)) {
    const next = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + 1, 1);
    return (next - wall.getTime()) / 60_000;
  }
  if (!dayMatches(f, wall)) return 24 * 60 - (wall.getUTCHours() * 60 + wall.getUTCMinutes());
  if (!f.hour.has(wall.getUTCHours())) return 60 - wall.getUTCMinutes();
  return f.minute.has(wall.getUTCMinutes()) ? 0 : 1;
}

const SEARCH_LIMIT = 50_000;
const HORIZON_MINUTES = 5 * 366 * 24 * 60;

/**
 * The first run strictly after `from`, in the job's timezone. Uses the zone's
 * offset at `from` (exact for Asia/Singapore, which has no DST). Null when the
 * expression or zone is invalid, or no run falls within five years.
 */
export function nextCronRun(expr: string, from: Date, timezone: string): Date | null {
  const f = parseCron(expr);
  const offset = tzOffsetMinutes(timezone, from);
  if (!f || offset === null) return null;
  const startMinute = Math.floor(from.getTime() / 60_000) + 1;
  let wall = new Date((startMinute + offset) * 60_000);
  const limit = wall.getTime() + HORIZON_MINUTES * 60_000;
  for (let i = 0; i < SEARCH_LIMIT && wall.getTime() <= limit; i++) {
    const skip = skipFrom(f, wall);
    if (skip === 0) return new Date(wall.getTime() - offset * 60_000);
    wall = new Date(wall.getTime() + skip * 60_000);
  }
  return null;
}
