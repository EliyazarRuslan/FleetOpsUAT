import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS } from '@/lib/chatLimits';
import { buildRequestTurns } from './requestTurns';

type Msg = { id: string; role: 'user' | 'assistant'; content: string };
const history = (n: number, content = 'hi'): Msg[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 === 0 ? 'user' : 'assistant', content }));

const bytes = (turns: unknown) => new TextEncoder().encode(JSON.stringify({ messages: turns })).length;
const totalChars = (turns: { content: string }[]) => turns.reduce((n, t) => n + t.content.length, 0);

describe('buildRequestTurns keeps the FleetOps and General clients inside the server caps', () => {
  it('strips client ids and keeps a short conversation as is', () => {
    expect(buildRequestTurns(history(3))).toEqual([
      { role: 'user', content: 'hi' }, { role: 'assistant', content: 'hi' }, { role: 'user', content: 'hi' },
    ]);
  });

  it('sends at most 20 turns and always starts with a user turn', () => {
    const turns = buildRequestTurns(history(39));
    expect(turns.length).toBeLessThanOrEqual(CHAT_LIMITS.maxTurns);
    expect(turns[0].role).toBe('user');
    expect(turns.at(-1)).toEqual({ role: 'user', content: 'hi' });
  });

  it('drops a leading assistant turn left by the 20-turn window', () => {
    // 21 turns: the last 20 would start with an assistant turn.
    const turns = buildRequestTurns(history(21));
    expect(turns[0].role).toBe('user');
    expect(turns).toHaveLength(19);
  });

  it('truncates long assistant replies to the per-message cap', () => {
    const h: Msg[] = [
      { id: 'a', role: 'user', content: 'q' },
      { id: 'b', role: 'assistant', content: 'r'.repeat(6000) },
      { id: 'c', role: 'user', content: 'q2' },
    ];
    const turns = buildRequestTurns(h);
    expect(turns[1].content).toHaveLength(CHAT_LIMITS.maxMessageChars);
  });

  it('drops the oldest turns until the total is within 24,000 chars', () => {
    const turns = buildRequestTurns(history(19, 'x'.repeat(4000)));
    expect(totalChars(turns)).toBeLessThanOrEqual(CHAT_LIMITS.maxTotalChars);
    expect(turns[0].role).toBe('user');
    expect(turns.at(-1)?.role).toBe('user');
  });

  it('keeps the JSON body under 64 KB even for multi-byte text', () => {
    const turns = buildRequestTurns(history(19, '车'.repeat(4000)));
    expect(bytes(turns)).toBeLessThanOrEqual(CHAT_LIMITS.maxBodyBytes);
    expect(turns.at(-1)?.role).toBe('user');
    expect(turns[0].role).toBe('user');
  });

  it('keeps consecutive user turns left by a failed send', () => {
    const h: Msg[] = [{ id: 'a', role: 'user', content: 'first' }, { id: 'b', role: 'user', content: 'retry' }];
    expect(buildRequestTurns(h)).toHaveLength(2);
  });
});
