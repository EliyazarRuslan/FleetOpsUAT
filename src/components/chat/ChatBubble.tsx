'use client';

import { useEffect, useRef, useState } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import { useModalOpen } from './useModalOpen';
import { usePopoverDismiss } from '@/hooks/usePopoverDismiss';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

function makeMessageId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// Versioned key: bumping the suffix invalidates any older on-disk shape. A
// missing key (fresh user, or the pre-v1 unversioned key) simply reads as empty.
const STORAGE_KEY = 'fleetops:chat-history:v1';
const MAX_HISTORY = 40;

/**
 * Read persisted history synchronously for a lazy useState initializer.
 * SSR-safe: returns [] on the server (no window), so the initial client render
 * matches server HTML — the chat panel is closed on first paint, so messages
 * never affect hydrated markup.
 */
function loadPersistedMessages(): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<ChatMessage> & { role: ChatMessage['role']; content: string }>;
    if (!Array.isArray(parsed)) return [];
    // Back-fill stable ids for legacy persisted messages that lacked them.
    return parsed.slice(-MAX_HISTORY).map((m) => ({
      id: m.id ?? makeMessageId(),
      role: m.role,
      content: m.content,
    }));
  } catch {
    return [];
  }
}

/**
 * The app's one assistant chat: a floating bubble on every dashboard page that
 * opens a non-modal panel. Use this rather than a page-level chat tab. The
 * dashboard layout reserves `--floating-bubble-clearance` at the bottom of the
 * page so it never covers pagination or export buttons, and it steps aside
 * while any modal or drawer is open so it never covers their buttons.
 */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- 4 useStates control unrelated concerns (input, messages, loading, error); each with own update source
export default function ChatBubble() {
  const { activeOverlay, setActiveOverlay } = useOverlay();
  // Hidden (not unmounted) while a modal/drawer is open, so history, draft and
  // an in-flight reply survive and the bubble comes back as it was.
  const modalOpen = useModalOpen();

  // Derived from the shared overlay coordinator: the chat panel is open
  // exactly while it is the active overlay, so another overlay taking over
  // closes it automatically — no state-sync effect needed.
  const open = activeOverlay === 'chat';

  const toggleOpen = () => setActiveOverlay(open ? null : 'chat');
  const closeChat = () => setActiveOverlay(null);
  // Lazy initializer reads persisted history once, synchronously — no mount
  // effect, no first-paint flash from an empty→loaded transition.
  const [messages, setMessages] = useState<ChatMessage[]>(loadPersistedMessages);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Escape closes the panel from anywhere and returns focus to the bubble
  // (the message box focuses itself on open).
  usePopoverDismiss(open, { onClose: closeChat, triggerRef, panelRef, focusOnOpen: false });

  // Persist
  // react-doctor-disable-next-line react-doctor/no-effect-chain -- syncing messages to localStorage on every change is a legit external-system sync, not derivable
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_HISTORY)));
    } catch {
      /* ignore */
    }
  }, [messages]);

  // Auto-scroll to bottom on new messages — DOM sync after render; cannot be replaced by a derived value
  // react-doctor-disable-next-line react-doctor/no-effect-chain -- imperative scrollTop mutation must happen after layout commit
  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open, isSending]);

  const send = async () => {
    const trimmed = input.trim();
    if (!trimmed || isSending) return;

    const next: ChatMessage[] = [...messages, { id: makeMessageId(), role: 'user', content: trimmed }];
    setMessages(next);
    setInput('');
    setIsSending(true);
    setError(null);

    try {
      // Strip client-only id before sending to the API
      const apiMessages = next.slice(-20).map(({ role, content }) => ({ role, content }));
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error((errPayload as { error?: string }).error ?? `Request failed (${res.status})`);
      }
      const payload = await res.json();
      if (!payload.success) {
        throw new Error(payload.error ?? `Request failed (${res.status})`);
      }
      setMessages((m) => [...m, { id: makeMessageId(), role: 'assistant', content: payload.data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat failed');
    } finally {
      setIsSending(false);
    }
  };

  const clearHistory = () => {
    setMessages([]);
    setError(null);
  };

  if (modalOpen) return null;

  return (
    <>
      {/* Floating trigger — respects iOS safe-area insets */}
      <button
        type="button"
        onClick={toggleOpen}
        ref={triggerRef}
        aria-label={open ? 'Close assistant' : 'Open assistant'}
        aria-expanded={open}
        style={{
          bottom: 'max(var(--floating-bubble-offset), env(safe-area-inset-bottom))',
          right: 'max(var(--floating-bubble-offset), env(safe-area-inset-right))',
        }}
        className="fixed z-[1100] flex size-12 items-center justify-center rounded-full bg-charcoal text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2"
      >
        {open ? (
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 9.75a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375m-13.5 3.01c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.184-4.183a1.14 1.14 0 01.778-.332 48.294 48.294 0 005.83-.498c1.585-.233 2.708-1.626 2.708-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
          </svg>
        )}
      </button>

      {/* Chat panel — bottom sheet on mobile, floating panel at sm+ */}
      {open && (
        <div
          // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- non-modal floating assistant panel: no backdrop, does not inert or block the page (coordinated via OverlayProvider) and stays interactive behind it; native <dialog> showModal() would trap focus and make the app inert, changing behavior
          role="dialog"
          ref={panelRef}
          aria-label="FleetOps assistant"
          className="fixed inset-x-0 bottom-0 z-[1100] flex h-[80dvh] max-h-[calc(100dvh-4rem)] w-full flex-col overflow-hidden rounded-t-2xl border border-neutral-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-20 sm:right-5 sm:h-[32rem] sm:max-h-[calc(100dvh-6rem)] sm:w-96 sm:rounded-2xl"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-neutral-100 bg-neutral-50 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-charcoal">FleetOps assistant</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearHistory}
                disabled={messages.length === 0}
                className="interactive rounded-md px-2 py-1 text-xs font-medium text-neutral-500 hover:bg-neutral-100 disabled:opacity-40"
                title="Clear history"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={closeChat}
                aria-label="Close"
                className="interactive rounded-md p-1 text-neutral-500 hover:bg-neutral-100"
              >
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Message list */}
          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <div className="flex size-10 items-center justify-center rounded-full bg-neutral-100">
                  <svg className="size-5 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.847.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-charcoal">Ask me anything</p>
                <p className="text-xs text-neutral-500 max-w-[240px]">
                  Live jobs, breakdowns, plates, and how to use the app.
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
                    m.role === 'user'
                      ? 'bg-charcoal text-white'
                      : 'bg-neutral-100 text-charcoal'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}

            {isSending && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1 rounded-2xl bg-neutral-100 px-3 py-2.5">
                  <span className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:0ms]" />
                  <span className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:150ms]" />
                  <span className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:300ms]" />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-neutral-100 bg-white p-3">
            <div className="flex items-end gap-2">
              <label htmlFor="chat-input" className="sr-only">Message</label>
              <textarea
                ref={(el) => { el?.focus(); }}
                id="chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Ask about fleet ops…"
                rows={1}
                disabled={isSending}
                maxLength={4000}
                className="flex-1 resize-none rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none focus:ring-2 focus:ring-charcoal/25 disabled:opacity-60"
                style={{ maxHeight: '120px' }}
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={isSending || input.trim().length === 0}
                aria-label="Send message"
                className="interactive flex size-10 shrink-0 items-center justify-center rounded-md bg-charcoal text-white transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
                </svg>
              </button>
            </div>
            <p className="mt-1 text-xs text-neutral-400">Enter to send · Shift+Enter new line</p>
          </div>
        </div>
      )}
    </>
  );
}
