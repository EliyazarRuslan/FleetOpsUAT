import { errorMessage } from './api';

/** Fetch a file route and hand the blob to the browser — errors surface instead of navigating to a JSON body. */
export async function downloadFile(href: string, filename: string): Promise<void> {
  const res = await fetch(href);
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error ?? `Export failed (HTTP ${res.status})`);
  }
  const url = URL.createObjectURL(await res.blob());
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export function downloadErrorMessage(e: unknown): string {
  return errorMessage(e, 'Export failed');
}
