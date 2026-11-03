/**
 * Request caps shared by the assistant chat routes (/api/chat, /api/ai/general)
 * and the panel that calls them. Client-safe: no server imports.
 */
export const CHAT_LIMITS = {
  /** Raw request body, checked before JSON parsing. */
  maxBodyBytes: 64 * 1024,
  /** Turns per request. */
  maxTurns: 20,
  maxMessageChars: 4000,
  /** Sum of all message contents in one request. */
  maxTotalChars: 24_000,
} as const;
