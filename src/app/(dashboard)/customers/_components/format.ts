export function fmtDate(v: string | null) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

export function fmtMoney(v: number | null) {
  if (v === null || v === undefined) return '—';
  return `$${Number(v).toLocaleString('en-SG', { minimumFractionDigits: 2 })}`;
}
