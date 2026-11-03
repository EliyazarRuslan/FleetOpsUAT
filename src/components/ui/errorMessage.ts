/**
 * Plain-language text for a failed request. Network and HTTP-status failures
 * become a sentence a dispatcher can act on; a readable server message (e.g.
 * a validation error) is kept verbatim.
 */

const FALLBACK = 'Something went wrong. Retry in a moment.';
const NETWORK = /failed to fetch|networkerror|load failed|network request failed/i;

const STATUS_TEXT: Array<[RegExp, string]> = [
  [/\b401\b/, 'Your session has ended. Sign in again, then retry.'],
  [/\b403\b/, "Your role doesn't have access to this."],
  [/\b404\b/, "This record couldn't be found. It may have been removed."],
  [/\b(408|504)\b/, 'The server took too long to answer. Retry in a moment.'],
  [/\b5\d\d\b/, 'The server had a problem. Retry in a moment.'],
];

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
}

export function plainErrorMessage(error: unknown): string {
  const raw = rawMessage(error).trim();
  if (!raw) return FALLBACK;
  if (NETWORK.test(raw)) return "Can't reach FleetOps. Check your connection, then retry.";
  const status = STATUS_TEXT.find(([pattern]) => pattern.test(raw));
  return status ? status[1] : raw;
}
