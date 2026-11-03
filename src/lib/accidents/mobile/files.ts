/**
 * Reading statement files from the phone. Every file sits behind an
 * access-checked route that needs the bearer token, which <img src> / <a href>
 * cannot carry — so bytes are fetched with auth and shown via a blob URL that
 * lives only in memory (never cached by the service worker: /api is not).
 */
import { getMobileToken, MobileApiError } from '@/lib/mobile/client';
import { statementPath } from './sync';

export async function fetchStatementBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const token = getMobileToken();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new MobileApiError(body?.error ?? 'Could not load the file.', res.status);
  }
  return res.blob();
}

export const attachmentPath = (ref: string, id: string) => `${statementPath(ref)}/files/${encodeURIComponent(id)}`;
export const sketchPath = (ref: string) => `${statementPath(ref)}/sketch`;
export const pdfPath = (ref: string) => `${statementPath(ref)}/pdf`;

/** Open the signed PDF (stub tab opened inside the tap, then pointed at the blob — popup blockers). */
export async function openStatementPdf(ref: string): Promise<void> {
  const stub = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  try {
    const url = URL.createObjectURL(await fetchStatementBlob(pdfPath(ref)));
    if (stub) stub.location.href = url;
    else window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    stub?.close();
    throw error;
  }
}
