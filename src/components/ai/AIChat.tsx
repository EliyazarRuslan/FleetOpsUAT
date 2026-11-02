'use client';

import { useState, useRef, useEffect, type ReactNode } from 'react';
import AiProvidersSettingsLink from './AiProvidersSettingsLink';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** "No AI provider" reply for a user who can assign one: show the settings link. */
  canConfigure?: boolean;
}

const UNAVAILABLE_MESSAGE = 'Sorry, the AI assistant is currently unavailable. Try again in a moment.';

/** A failure the server explained (e.g. the assigned AI provider cannot be used). */
class ChatServiceError extends Error {
  constructor(message: string, readonly canConfigure = false) {
    super(message);
  }
}

function makeMessageId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const SUGGESTIONS: { prompt: string; hint: string; icon: ReactNode }[] = [
  {
    prompt: 'What is our current fleet utilization rate?',
    hint: 'Snapshot of active vs idle vehicles',
    icon: (
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3v18h18M7 15l3-3 4 4 6-7" />
      </svg>
    ),
  },
  {
    prompt: 'Which vehicles should we consider decommissioning?',
    hint: 'Aging or underperforming assets',
    icon: (
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M10 3h4a1 1 0 011 1v3H9V4a1 1 0 011-1z" />
      </svg>
    ),
  },
  {
    prompt: 'How can we reduce maintenance costs?',
    hint: 'Spend drivers and savings levers',
    icon: (
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317a1 1 0 011.35 0l1.2 1.1a1 1 0 00.9.24l1.6-.4a1 1 0 011.2.9l.2 1.65a1 1 0 00.55.8l1.45.75a1 1 0 01.4 1.4l-.85 1.4a1 1 0 000 1l.85 1.4a1 1 0 01-.4 1.4l-1.45.75a1 1 0 00-.55.8l-.2 1.65a1 1 0 01-1.2.9l-1.6-.4a1 1 0 00-.9.24l-1.2 1.1a1 1 0 01-1.35 0l-1.2-1.1a1 1 0 00-.9-.24l-1.6.4a1 1 0 01-1.2-.9l-.2-1.65a1 1 0 00-.55-.8L3.4 14.8a1 1 0 01-.4-1.4l.85-1.4a1 1 0 000-1L3 9.6a1 1 0 01.4-1.4l1.45-.75a1 1 0 00.55-.8l.2-1.65a1 1 0 011.2-.9l1.6.4a1 1 0 00.9-.24l1.2-1.1zM12 15a3 3 0 100-6 3 3 0 000 6z" />
      </svg>
    ),
  },
  {
    prompt: 'What is the optimal fleet size for current demand?',
    hint: 'Right-sizing against bookings',
    icon: (
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
      </svg>
    ),
  },
];

export default function AIChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  // Synchronous re-entry lock — a state flag lags a rapid double Enter/click.
  const sendingRef = useRef(false);

  // block:'nearest' — default 'start' scroll-chains into the overflow-hidden
  // html/body (fixed-viewport dashboard shell) and strands the document at a
  // phantom offset.
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages]);

  useEffect(() => {
    return () => {
      // react-doctor-disable-next-line react-doctor/exhaustive-deps -- ref read in cleanup is intentional: the controller is created later in handleSend; unmount must abort whichever stream is in-flight at that moment, not a value captured at mount (which would be null)
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSend = async () => {
    if (sendingRef.current || !input.trim() || streaming) return;
    sendingRef.current = true;
    const userMsg: Message = { id: makeMessageId(), role: 'user', content: input.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');
    setStreaming(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: newMessages.map(m => ({ role: m.role, content: m.content })) }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown; canConfigure?: unknown } | null;
        throw new ChatServiceError(
          typeof payload?.error === 'string' ? payload.error : UNAVAILABLE_MESSAGE,
          payload?.code === 'ai_not_configured' && payload.canConfigure === true,
        );
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let assistantContent = '';
      const assistantId = makeMessageId();
      setMessages(prev => [...prev, { id: assistantId, role: 'assistant', content: '' }]);

      while (reader) {
        // Sequential: SSE stream must be read chunk-by-chunk in order.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value);
        const lines = text.split('\n').filter(l => l.startsWith('data: '));
        for (const line of lines) {
          const data = line.slice(6);
          if (data === '[DONE]') break;
          let parsed: { content?: unknown; error?: unknown };
          try {
            parsed = JSON.parse(data);
          } catch { continue; }
          if (typeof parsed.error === 'string') {
            // Provider failure mid-stream: show it as the assistant's error reply.
            const errorText = parsed.error;
            setMessages(prev => [...prev.slice(0, -1), { id: assistantId, role: 'assistant', content: assistantContent ? `${assistantContent}\n\n${errorText}` : errorText }]);
          } else if (typeof parsed.content === 'string') {
            assistantContent += parsed.content;
            setMessages(prev => [...prev.slice(0, -1), { id: assistantId, role: 'assistant', content: assistantContent }]);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const known = err instanceof ChatServiceError;
        const content = known ? err.message : UNAVAILABLE_MESSAGE;
        setMessages(prev => [...prev, { id: makeMessageId(), role: 'assistant', content, canConfigure: known && err.canConfigure }]);
      }
    } finally {
      setStreaming(false);
      sendingRef.current = false;
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 rounded-xl border border-neutral-200 bg-surface-raised px-3 py-4 sm:px-5 sm:py-5 min-h-[420px]">
      <div className="flex-1 overflow-y-auto min-h-0 space-y-4 pb-4">
        {messages.length === 0 && (
          <div className="py-8 sm:py-12">
            <div className="flex flex-col items-center text-center">
              <div className="flex size-12 items-center justify-center rounded-xl bg-primary-50 text-primary-accessible mb-3">
                <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </div>
              <h3 className="text-base font-semibold text-ink mb-1">How can I help with your fleet today?</h3>
              <p className="text-sm text-neutral-500 mb-6">Pick a prompt to get started, or ask anything below.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl mx-auto">
              {SUGGESTIONS.map(s => (
                <button
                  key={s.prompt}
                  type="button"
                  onClick={() => { setInput(s.prompt); }}
                  className="group flex items-start gap-3 rounded-xl border border-neutral-200 bg-surface-raised p-3 text-left hover:border-primary/40 hover:bg-primary-50/40 transition-colors"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-accessible group-hover:bg-primary-100">
                    {s.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{s.prompt}</span>
                    <span className="mt-0.5 block text-xs text-neutral-500">{s.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] md:max-w-[70%] px-4 py-3 rounded-2xl text-sm ${msg.role === 'user' ? 'bg-primary text-[var(--color-on-primary)]' : 'bg-surface-raised border border-neutral-200 text-neutral-700'}`}>
              <div className="whitespace-pre-wrap">{msg.content}</div>
              {msg.canConfigure && <AiProvidersSettingsLink className="mt-2 text-primary-accessible" />}
            </div>
          </div>
        ))}
        {streaming && messages[messages.length - 1]?.content === '' && (
          <div className="flex justify-start">
            <div className="bg-surface-raised border border-neutral-200 px-4 py-3 rounded-2xl">
              <div className="flex gap-1"><span className="size-2 bg-neutral-400 rounded-full pulse-dot" /><span className="size-2 bg-neutral-400 rounded-full pulse-dot csp-static-9686ab565b8d"  /><span className="size-2 bg-neutral-400 rounded-full pulse-dot csp-static-df6998180431"  /></div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-neutral-200 pt-4">
        <div className="flex gap-2">
          <input type="text" aria-label="Ask about your fleet" value={input} onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSend(); }}
            placeholder="Ask about your fleet..."
            className="flex-1 px-4 py-3 text-sm bg-surface-raised border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-light"
            disabled={streaming} />
          <button type="button" onClick={handleSend} disabled={streaming || !input.trim()}
            className="interactive px-6 py-3 bg-primary text-[var(--color-on-primary)] rounded-xl hover:bg-primary-dark disabled:opacity-50">
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
