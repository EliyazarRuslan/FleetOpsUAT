/** en-SG display date for an ISO yyyy-mm-dd string. */
export function fmtDate(iso: string): string {
  if (!iso) return '';
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** "01 Jul 2026 – 31 Jul 2026", or a single date when from === to. */
export function fmtRangeLabel(from: string, to: string): string {
  if (!from || !to) return '';
  return from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`;
}

/** First and last day of the current month, as ISO strings. */
export function currentMonth(): { from: string; to: string } {
  const now = new Date();
  const iso = (date: Date) => date.toLocaleDateString('en-CA');
  return {
    from: iso(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}
