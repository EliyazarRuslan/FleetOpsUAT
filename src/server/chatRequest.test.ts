import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS } from '@/lib/chatLimits';
import { parseChatRequest } from './chatRequest';

type Turn = { role: 'user' | 'assistant'; content: string };

const req = (body: string, headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

/** A body whose stream is larger than the cap but carries no Content-Length. */
const streamedReq = (bytes: number) => {
  const chunk = new TextEncoder().encode('x'.repeat(8192));
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes) return controller.close();
      sent += chunk.length;
      controller.enqueue(chunk);
    },
  });
  return new NextRequest('http://localhost/api/chat', { method: 'POST', body: stream, duplex: 'half' } as unknown as ConstructorParameters<typeof NextRequest>[1]);
};

/** Alternating turns that start and end with the user. */
const turns = (n: number, content = 'hi'): Turn[] =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content }));

const parse = (body: unknown, headers?: Record<string, string>) => parseChatRequest(req(JSON.stringify(body), headers));

describe('CHAT_LIMITS', () => {
  it('pins the agreed caps', () => {
    expect(CHAT_LIMITS).toEqual({ maxBodyBytes: 64 * 1024, maxTurns: 20, maxMessageChars: 4000, maxTotalChars: 24_000 });
  });
});

describe('parseChatRequest size guard', () => {
  it('rejects a declared Content-Length over 64 KB with 413 before reading the body', async () => {
    const r = await parseChatRequest(req('{"messages":[]}', { 'content-length': String(64 * 1024 + 1) }));
    expect(r).toEqual({ ok: false, status: 413, error: 'Request too large' });
  });

  it('rejects an oversized body with no Content-Length header with 413', async () => {
    const r = await parseChatRequest(streamedReq(70 * 1024));
    expect(r).toMatchObject({ ok: false, status: 413 });
  });

  it('accepts a body just under the cap', async () => {
    const r = await parse({ messages: [{ role: 'user', content: 'ok' }] }, { 'content-length': '40' });
    expect(r.ok).toBe(true);
  });

  it('returns 400 for a body that is not JSON', async () => {
    expect(await parseChatRequest(req('not json'))).toEqual({ ok: false, status: 400, error: 'Invalid request body' });
  });
});

describe('parseChatRequest schema', () => {
  it('accepts up to 20 turns starting and ending with the user', async () => {
    const r = await parse({ messages: turns(19) });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.messages).toHaveLength(19);
  });

  it.each([
    ['more than 20 messages', { messages: [...turns(21)] }],
    ['no messages', { messages: [] }],
    ['an empty message', { messages: [{ role: 'user', content: '' }] }],
    ['a message over 4000 chars', { messages: [{ role: 'user', content: 'x'.repeat(4001) }] }],
    ['a system role', { messages: [{ role: 'system', content: 'x' }] }],
    ['an unknown key on a message', { messages: [{ role: 'user', content: 'x', id: 'm1' }] }],
    ['an unknown top-level key', { messages: [{ role: 'user', content: 'x' }], model: 'gpt-x' }],
    ['a first message from the assistant', { messages: [{ role: 'assistant', content: 'a' }, { role: 'user', content: 'u' }] }],
    ['a last message from the assistant', { messages: [{ role: 'user', content: 'u' }, { role: 'assistant', content: 'a' }] }],
    ['more than 24,000 chars in total', { messages: turns(7, 'x'.repeat(3500)) }],
  ])('returns 400 for %s', async (_label, body) => {
    expect(await parse(body)).toEqual({ ok: false, status: 400, error: 'Invalid request body' });
  });

  it('accepts exactly 24,000 chars in total', async () => {
    const messages = turns(7, 'x'.repeat(3429)).map((t, i) => (i === 6 ? { ...t, content: 'x'.repeat(3426) } : t));
    expect(messages.reduce((n, t) => n + t.content.length, 0)).toBe(24_000);
    const r = await parse({ messages });
    expect(r.ok).toBe(true);
  });
});
