// Dates and times use the shared helpers in `@/lib/format/date`.
import { fmtDate } from '@/lib/format/date';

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

/** Meta labels that only ever carry an internal key. */
const ID_LABEL = /^(record|id|record id|row id|event id)$/i;
/** UUIDs and cuids (vehicles.id) — internal keys, never business references. */
const RAW_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|c[a-z0-9]{20,})$/i;

/** Meta rows to show: blanks and internal ids dropped; business refs (BD-0007) kept. */
export function visibleMeta(meta: Readonly<Record<string, string>> | undefined): Array<[string, string]> {
  return Object.entries(meta ?? {}).filter(([key, value]) => value && !ID_LABEL.test(key.trim()) && !RAW_ID.test(value.trim()));
}

/** Photo caption: "12 Oct 2026 · SGA1234A" (either part alone when the other is missing). */
export function photoCaption(at: string, plate: string | undefined): string {
  return [fmtDate(at), plate?.trim()].filter(Boolean).join(' · ');
}
