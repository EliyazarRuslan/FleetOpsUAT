/**
 * Small formatting helpers shared across mobile-web screens.
 */

/** "2h ago" / "3d ago" / "just now" relative time from an ISO string. */
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const diffMs = Date.now() - then;
  const sec = Math.round(diffMs / 1000);
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString('en-SG', {
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Singapore',
  });
}

/** "9 Jun 2026, 14:30" absolute datetime. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

const SGD_FORMAT = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
});

/** SGD currency, "—" when null. */
export function formatSgd(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return SGD_FORMAT.format(amount);
}

/**
 * "Last checked 10:42" (today, Singapore time) or "Last checked 12 Oct, 10:42".
 * Empty string when the time is unknown — callers then say nothing rather
 * than imply a fresh check.
 */
export function formatCheckedAt(ms: number | null | undefined, now: number = Date.now()): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const tz = 'Asia/Singapore';
  const day = (t: number) => new Date(t).toLocaleDateString('en-SG', { timeZone: tz });
  const time = new Date(ms).toLocaleTimeString('en-SG', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  });
  if (day(ms) === day(now)) return `Last checked ${time}`;
  const date = new Date(ms).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: tz });
  return `Last checked ${date}, ${time}`;
}

/** "9:30", "0930", "09.30", "2:15 pm" → "HH:MM" (24h); null when unreadable. */
export function normaliseClockTime(raw: string | null | undefined): string | null {
  const m = /^\s*(\d{1,2})[:.]?(\d{2})(?::\d{2})?\s*(am|pm)?\s*$/i.exec(raw ?? '');
  if (!m) return null;
  const minute = Number(m[2]);
  const half = m[3]?.toLowerCase();
  const raw12 = Number(m[1]);
  const hour = half === 'pm' && raw12 < 12 ? raw12 + 12 : half === 'am' && raw12 === 12 ? 0 : raw12;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Display-only clock time: "HH:MM" when readable, otherwise the trimmed
 * original (a slot word such as "AM" stays as typed); null when empty.
 * Never used for values sent to the server.
 */
export function displayClockTime(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  return normaliseClockTime(trimmed) ?? trimmed;
}
