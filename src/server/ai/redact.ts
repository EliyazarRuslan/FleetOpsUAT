/**
 * Strips credential material from provider-originated text before it is
 * stored (last_test_message), returned to the browser or logged.
 */
const KEY_TOKEN_RE = /\b(?:sk-ant|sk|key)-[A-Za-z0-9_*-]{8,}/g;
const BEARER_RE = /\bBearer\s+[^\s"',;]+/gi;
const HEADER_RE = /\b(x-api-key|api-key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi;

function replaceAll(text: string, needle: string, replacement: string): string {
  return needle ? text.split(needle).join(replacement) : text;
}

export function redactSecrets(text: string, apiKey?: string): string {
  let out = String(text ?? '');
  const key = apiKey?.trim() ?? '';
  if (key.length >= 4) {
    out = replaceAll(out, key, '[key]');
    // Providers often echo a key as prefix…suffix; drop long fragments too.
    if (key.length >= 16) {
      out = replaceAll(out, key.slice(0, 8), '[key]');
      out = replaceAll(out, key.slice(-8), '[key]');
    }
  }
  return out
    .replace(BEARER_RE, 'Bearer [key]')
    .replace(HEADER_RE, '$1$2[key]')
    .replace(KEY_TOKEN_RE, '[key]');
}

/** Redact, collapse whitespace and cap the length (for stored/displayed messages). */
export function safeProviderMessage(text: string, apiKey?: string, max = 300): string {
  const clean = redactSecrets(text, apiKey).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}
