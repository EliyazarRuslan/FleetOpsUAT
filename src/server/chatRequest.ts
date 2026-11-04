import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { CHAT_LIMITS } from '@/lib/chatLimits';

/**
 * Bounded parse of an assistant chat request body ({ messages: [...] }),
 * shared by /api/chat and /api/ai/general:
 * - 413 when Content-Length or the streamed body exceeds 64 KB (never
 *   buffers more than the cap, even without a Content-Length header);
 * - 400 unless the JSON matches the strict schema: 1–20 turns, each 1–4000
 *   chars, ≤ 24,000 chars in total, no unknown keys, first and last turn from
 *   the user (no forged trailing assistant turn).
 */

const messageSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(CHAT_LIMITS.maxMessageChars),
});

export const chatRequestSchema = z
  .strictObject({
    messages: z.array(messageSchema).min(1).max(CHAT_LIMITS.maxTurns),
  })
  .superRefine(({ messages }, ctx) => {
    const total = messages.reduce((n, m) => n + m.content.length, 0);
    if (total > CHAT_LIMITS.maxTotalChars) {
      ctx.addIssue({ code: 'custom', path: ['messages'], message: 'Conversation too long' });
    }
    if (messages[0]?.role !== 'user' || messages.at(-1)?.role !== 'user') {
      ctx.addIssue({ code: 'custom', path: ['messages'], message: 'Conversation must start and end with a user message' });
    }
  });

export type ChatTurn = z.infer<typeof messageSchema>;

export type ChatRequestResult =
  | { ok: true; messages: ChatTurn[] }
  | { ok: false; status: 400 | 413; error: string };

const TOO_LARGE: ChatRequestResult = { ok: false, status: 413, error: 'Request too large' };
const INVALID: ChatRequestResult = { ok: false, status: 400, error: 'Invalid request body' };

class BodyTooLargeError extends Error {}

/** Reads the body as text, aborting as soon as it passes `maxBytes`. */
async function readCappedText(request: NextRequest, maxBytes: number): Promise<string> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

export async function parseChatRequest(request: NextRequest): Promise<ChatRequestResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > CHAT_LIMITS.maxBodyBytes) return TOO_LARGE;

  let text: string;
  try {
    text = await readCappedText(request, CHAT_LIMITS.maxBodyBytes);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return TOO_LARGE;
    return INVALID;
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return INVALID;
  }
  const parsed = chatRequestSchema.safeParse(json);
  return parsed.success ? { ok: true, messages: parsed.data.messages } : INVALID;
}
