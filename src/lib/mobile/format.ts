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
