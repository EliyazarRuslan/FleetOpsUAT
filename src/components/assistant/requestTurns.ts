import { CHAT_LIMITS } from '@/lib/chatLimits';

interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface RequestTurn {
  role: 'user' | 'assistant';
  content: string;
}

const encoder = new TextEncoder();
const bodyBytes = (turns: RequestTurn[]) => encoder.encode(JSON.stringify({ messages: turns })).length;
const totalChars = (turns: RequestTurn[]) => turns.reduce((n, t) => n + t.content.length, 0);

/**
 * The turns one request sends, shaped to pass the server caps (CHAT_LIMITS):
 * client ids stripped, each message cut to 4000 chars (long assistant replies
 * lose their tail), the newest ≤ 20 turns, oldest dropped until the total is
 * ≤ 24,000 chars and the JSON body ≤ 64 KB, and never a leading assistant
 * turn. The history always ends with the user's new message.
 */
export function buildRequestTurns(history: readonly HistoryMessage[]): RequestTurn[] {
  let turns: RequestTurn[] = history
    .slice(-CHAT_LIMITS.maxTurns)
    .map(({ role, content }) => ({ role, content: content.slice(0, CHAT_LIMITS.maxMessageChars) }));

  const tooBig = () => totalChars(turns) > CHAT_LIMITS.maxTotalChars || bodyBytes(turns) > CHAT_LIMITS.maxBodyBytes;
  while (turns.length > 1 && (tooBig() || turns[0].role !== 'user')) {
    turns = turns.slice(1);
  }
  return turns;
}
