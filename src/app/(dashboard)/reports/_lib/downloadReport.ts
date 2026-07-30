// Shared by the registry list and the dashboard toolbar so both produce
// identically named workbooks for the same range.

export interface ReportRange {
  from: string;
  to: string;
}

/**
 * Fetch a report workbook and hand it to the browser as a download.
 * Throws with the server's message so the caller can surface it.
 */
export async function downloadReportWorkbook(key: string, range: ReportRange): Promise<void> {
  const query = new URLSearchParams({ from: range.from, to: range.to });
  const response = await fetch(`/api/reports/${key}/download?${query}`);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error((body as { error?: string } | null)?.error ?? `Download failed (${response.status})`);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fleetops-${key}-${range.from}-${range.to}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Query string carrying a range onto another reports route. */
export function rangeQuery(range: ReportRange): string {
  return new URLSearchParams({ from: range.from, to: range.to }).toString();
}
