'use client';

import { useEffect, useRef } from 'react';
import type { AssistantTabConfig } from './assistantTabs';
import type { AssistantConversation, AssistantMessage } from './useAssistantConversation';
import AssistantComposer from './AssistantComposer';
import { ArrowRightIcon, SparkleIcon } from './AssistantIcons';
import AiProvidersSettingsLink from '@/components/ai/AiProvidersSettingsLink';

interface AssistantConversationViewProps {
  tab: AssistantTabConfig;
  conversation: AssistantConversation;
  firstName: string | null;
  inputId: string;
}

function EmptyState({ tab, firstName, disabled, onSelect }: {
  tab: AssistantTabConfig;
  firstName: string | null;
  disabled: boolean;
  onSelect: (prompt: string) => void;
}) {
  return (
    <div className="mt-auto shrink-0 pt-4">
      <h3 className="text-lg font-semibold text-ink">{firstName ? `Hi ${firstName}, how can I help?` : 'How can I help?'}</h3>
      <p className="mt-1 text-sm text-neutral-600">{tab.description}</p>
      <p className="mt-6 text-xs font-medium text-neutral-500">Suggested</p>
      <ul aria-label="Suggested questions" className="mt-2 flex flex-col gap-2">
        {tab.suggestions.map((prompt) => (
          <li key={prompt}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelect(prompt)}
              className="interactive group flex min-h-11 w-full items-center gap-3 rounded-lg border border-warm-border bg-surface-raised px-3 py-2 text-left text-sm text-ink transition-colors hover:border-[var(--color-primary)] hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="min-w-0 flex-1">{prompt}</span>
              <span className="shrink-0 text-neutral-500 transition-transform group-hover:translate-x-0.5 group-hover:text-primary-accessible motion-reduce:transition-none motion-reduce:group-hover:translate-x-0">
                <ArrowRightIcon />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Plain text only: content is a React text child, never HTML (no markdown injection). */
function MessageItem({ message, assistantName }: { message: AssistantMessage; assistantName: string }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-muted-bg px-3 py-2 text-sm text-ink">{message.content}</p>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-2 text-xs font-semibold text-ink">
        <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-sm bg-primary-100 text-primary-accessible">
          <SparkleIcon className="size-3" />
        </span>
        {assistantName}
      </p>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">{message.content}</p>
    </div>
  );
}

function Thinking() {
  return (
    // Plain text inside the log (no nested live region): the log announces it once.
    <div className="flex items-center gap-1 py-1">
      <span className="sr-only">Assistant is replying</span>
      <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:0ms]" />
      <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:150ms]" />
      <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-neutral-400 [animation-delay:300ms]" />
    </div>
  );
}

/** One tab's message log, empty state, error and composer. */
export default function AssistantConversationView({ tab, conversation, firstName, inputId }: AssistantConversationViewProps) {
  const { messages, draft, isSending, error, canConfigure, setDraft, send } = conversation;
  const logRef = useRef<HTMLDivElement>(null);
  const assistantName = tab.id === 'general' ? 'General' : 'FleetOps Assistant';

  // DOM sync after commit: keep the newest message in view.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, isSending]);

  return (
    <>
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label={`${tab.label} conversation`}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4"
      >
        {messages.length === 0 && (
          <EmptyState tab={tab} firstName={firstName} disabled={isSending} onSelect={(p) => void send(p)} />
        )}
        {messages.map((m) => <MessageItem key={m.id} message={m} assistantName={assistantName} />)}
        {isSending && <Thinking />}
      </div>
      {error && (
        <div role="alert" className="mx-4 mb-3 shrink-0 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">
          <p>{error}</p>
          {canConfigure && <AiProvidersSettingsLink className="mt-1" />}
        </div>
      )}
      <AssistantComposer
        inputId={inputId}
        value={draft}
        placeholder={tab.placeholder}
        notice={tab.notice}
        isSending={isSending}
        onChange={setDraft}
        onSend={() => void send(draft)}
      />
    </>
  );
}
