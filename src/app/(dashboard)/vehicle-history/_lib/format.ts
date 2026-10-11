// Dates and times use the shared helpers in `@/lib/format/date`.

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
