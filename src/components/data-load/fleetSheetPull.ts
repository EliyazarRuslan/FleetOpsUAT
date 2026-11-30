/**
 * Fetches a loader's workbook from the Google Sheet set up on the server and
 * hands it back as the same kind of File a person would have picked, so the
 * preview and commit steps treat both sources identically.
 */
export async function fetchSheet(url: string, label: string, now: Date = new Date()): Promise<File> {
  const res = await fetch(url, { method: 'POST' });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? 'Could not pull the Google Sheet');
  }
  return new File([await res.blob()], sheetFileName(now, label), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** The fleet listing's sheet. */
export function fetchFleetSheet(now: Date = new Date()): Promise<File> {
  return fetchSheet('/api/fleet/upload/google-sheet', 'Fleet listing', now);
}

/** "Fleet listing (Google Sheet) 2026-11-18 15.42.xlsx" — when it was pulled, device time. */
export function sheetFileName(now: Date, label = 'Fleet listing'): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}.${p(now.getMinutes())}`;
  return `${label} (Google Sheet) ${stamp}.xlsx`;
}
