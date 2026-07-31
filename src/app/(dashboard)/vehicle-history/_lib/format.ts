const SG_TIME_ZONE = 'Asia/Singapore';

// Hoisted so the timeline builds one formatter, not one per row.
const DAY_TIME = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const DAY_ONLY = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** "22 Jul, 14:05" — the exact time an event landed, in SGT. */
export function formatEventTime(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '—';
  return DAY_TIME.format(date);
}

/** "22 Jul 2026" — used for the "since" line under the header. */
export function formatDay(at: string | null): string {
  if (!at) return '—';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '—';
  return DAY_ONLY.format(date);
}

/**
 * Only render attachments the app itself stored — the two paths the timeline
 * sources emit. Keeps a bad row from turning into an arbitrary outbound
 * request or a `javascript:` src.
 */
export function isRenderablePhoto(url: string): boolean {
  return url.startsWith('/uploads/') || url.startsWith('/api/uploads/');
}

/** Turn a snake_case / camelCase meta key into a readable label. */
export function humanizeKey(key: string): string {
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}
