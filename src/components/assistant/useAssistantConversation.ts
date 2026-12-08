'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { buildRequestTurns } from './requestTurns';
import { MAX_HISTORY, historyKey, readStored, writeStored, type AssistantTabConfig } from './assistantTabs';
import type { JobDraftResult } from '@/lib/aiJobs/draftRules';
import { readStoredDraftState, readStoredDrafts, type DraftRowState } from './jobDrafts/draftRowState';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Job draft card data from the server's draft_jobs result (never from model text). */
  drafts?: JobDraftResult;
  /** Per-row create progress for `drafts`, keyed by row key. */
  draftState?: Record<string, DraftRowState>;
}

interface ConversationState {
  messages: AssistantMessage[];
  draft: string;
  isSending: boolean;
  error: string | null;
  /** The error is "no AI provider assigned" and this user can assign one. */
  canConfigure: boolean;
}

type Action =
  | { type: 'draft'; value: string }
  | { type: 'sent'; message: AssistantMessage }
  | { type: 'replied'; message: AssistantMessage }
  | { type: 'failed'; error: string; canConfigure: boolean }
  | { type: 'draftRow'; messageId: string; key: string; state: DraftRowState }
  | { type: 'noted'; message: AssistantMessage }
  | { type: 'cleared' };

export interface AssistantConversation extends ConversationState {
  setDraft: (value: string) => void;
  send: (text: string) => Promise<void>;
  clear: () => void;
  /** Record one draft row's create progress on its assistant message. */
  updateDraftRow: (messageId: string, key: string, state: DraftRowState) => void;
  /** Append a local assistant note (e.g. what the card created); not a server reply. */
  addNote: (content: string) => void;
}

function makeMessageId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isStoredMessage(v: unknown): v is { id?: unknown; role: AssistantMessage['role']; content: string; drafts?: unknown; draftState?: unknown } {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  return (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length > 0;
}

/** Persisted history for one tab. Malformed or unreadable storage reads as empty. */
export function loadMessages(storageKey: string): AssistantMessage[] {
  const raw = readStored(storageKey);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Back-fill ids defensively; stored rows should always carry one.
    return parsed
      .filter(isStoredMessage)
      .slice(-MAX_HISTORY)
      .map((m) => {
        const drafts = m.role === 'assistant' ? readStoredDrafts(m.drafts) : undefined;
        const draftState = drafts ? readStoredDraftState(m.draftState) : undefined;
        return {
          id: typeof m.id === 'string' ? m.id : makeMessageId(),
          role: m.role,
          content: m.content,
          ...(drafts ? { drafts } : {}),
          ...(draftState ? { draftState } : {}),
        };
      });
  } catch {
    return [];
  }
}

function reducer(state: ConversationState, action: Action): ConversationState {
  switch (action.type) {
    case 'draft':
      return { ...state, draft: action.value };
    case 'sent':
      return { ...state, messages: [...state.messages, action.message], draft: '', isSending: true, error: null, canConfigure: false };
    case 'replied':
      return { ...state, messages: [...state.messages, action.message], isSending: false };
    case 'failed':
      return { ...state, isSending: false, error: action.error, canConfigure: action.canConfigure };
    case 'draftRow':
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === action.messageId ? { ...m, draftState: { ...m.draftState, [action.key]: action.state } } : m,
        ),
      };
    case 'noted':
      return { ...state, messages: [...state.messages, action.message] };
    case 'cleared':
      return { ...state, messages: [], error: null, canConfigure: false };
  }
}

interface ReplyPayload {
  success?: boolean;
  error?: string;
  code?: string;
  canConfigure?: boolean;
  data?: { reply?: string; drafts?: unknown };
}

/** A failed reply; `canConfigure` only for the server's `ai_not_configured` code. */
class ReplyError extends Error {
  constructor(message: string, readonly canConfigure = false) {
    super(message);
  }
}

async function requestReply(endpoint: string, history: AssistantMessage[]): Promise<{ reply: string; drafts?: JobDraftResult }> {
  // Ids stripped and trimmed to the server caps (20 turns, 24,000 chars, 64 KB, user first).
  const messages = buildRequestTurns(history);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok) {
    // The routes return generic, user-safe error text (429, 503, 502…).
    const failure = (await res.json().catch(() => ({}))) as ReplyPayload;
    throw new ReplyError(
      failure.error ?? `Request failed (${res.status})`,
      failure.code === 'ai_not_configured' && failure.canConfigure === true,
    );
  }
  const payload = (await res.json().catch(() => ({}))) as ReplyPayload;
  if (!payload.success || typeof payload.data?.reply !== 'string') {
    throw new Error(payload.error ?? 'The assistant could not answer.');
  }
  const drafts = readStoredDrafts(payload.data.drafts);
  return drafts ? { reply: payload.data.reply, drafts } : { reply: payload.data.reply };
}

/** One tab's conversation: history (persisted per tab and user), draft, pending flag and error. */
export function useAssistantConversation(tab: AssistantTabConfig, userId: number): AssistantConversation {
  const storageKey = historyKey(tab.id, userId);
  const [state, dispatch] = useReducer(reducer, storageKey, (key) => ({
    messages: loadMessages(key),
    draft: '',
    isSending: false,
    error: null,
    canConfigure: false,
  }));

  // External-system sync: mirror history to localStorage on every change.
  useEffect(() => {
    writeStored(storageKey, JSON.stringify(state.messages.slice(-MAX_HISTORY)));
  }, [state.messages, storageKey]);

  // Synchronous in-flight guard: two sends in one tick (a double Enter) both
  // see the stale isSending=false, so state alone cannot stop the second.
  const inFlight = useRef(false);
  const { messages } = state;
  const send = useCallback(async (text: string) => {
    const content = text.trim();
    if (!content || inFlight.current) return;
    inFlight.current = true;
    const message: AssistantMessage = { id: makeMessageId(), role: 'user', content };
    dispatch({ type: 'sent', message });
    try {
      const { reply, drafts } = await requestReply(tab.endpoint, [...messages, message]);
      dispatch({ type: 'replied', message: { id: makeMessageId(), role: 'assistant', content: reply, ...(drafts ? { drafts } : {}) } });
    } catch (err) {
      dispatch({
        type: 'failed',
        error: err instanceof Error ? err.message : 'The assistant could not answer.',
        canConfigure: err instanceof ReplyError && err.canConfigure,
      });
    } finally {
      inFlight.current = false;
    }
  }, [messages, tab.endpoint]);

  const setDraft = useCallback((value: string) => dispatch({ type: 'draft', value }), []);
  const clear = useCallback(() => dispatch({ type: 'cleared' }), []);
  const updateDraftRow = useCallback(
    (messageId: string, key: string, rowState: DraftRowState) => dispatch({ type: 'draftRow', messageId, key, state: rowState }),
    [],
  );
  const addNote = useCallback(
    (content: string) => dispatch({ type: 'noted', message: { id: makeMessageId(), role: 'assistant', content } }),
    [],
  );

  return { ...state, setDraft, send, clear, updateDraftRow, addNote };
}
