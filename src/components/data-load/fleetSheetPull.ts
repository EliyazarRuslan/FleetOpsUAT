/**
 * Fetches the fleet listing from the Google Sheet set up on the server and
 * hands it back as the same kind of File a person would have picked, so the
 * preview and commit steps treat both sources identically.
 */
export async function fetchFleetSheet(now: Date = new Date()): Promise<File> {
  const res = await fetch('/api/fleet/upload/google-sheet', { method: 'POST' });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? 'Could not pull the Google Sheet');
  }
  return new File([await res.blob()], sheetFileName(now), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** "Fleet listing (Google Sheet) 2026-11-18 15.42.xlsx" — when it was pulled, device time. */
export function sheetFileName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}.${p(now.getMinutes())}`;
  return `Fleet listing (Google Sheet) ${stamp}.xlsx`;
}
