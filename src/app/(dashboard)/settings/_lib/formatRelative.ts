/** "5m ago" style age of an ISO timestamp; "—" when missing or unparseable. */
export function formatRelative(iso: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86_400)}d ago`;
}

/** True when the timestamp is missing, unparseable, or older than `maxAgeMs`. */
export function isOlderThan(iso: string | null, maxAgeMs: number): boolean {
  if (!iso) return true;
  const ts = new Date(iso).getTime();
  return Number.isNaN(ts) || Date.now() - ts > maxAgeMs;
}
