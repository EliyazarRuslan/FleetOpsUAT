'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import type { KeyboardEvent } from 'react';
import { SendIcon } from './AssistantIcons';

interface AssistantComposerProps {
  inputId: string;
  value: string;
  placeholder: string;
  /** Persistent muted line above the key hint. */
  notice?: string;
  isSending: boolean;
  onChange: (value: string) => void;
  onSend: () => void;
}

/** Message box: Enter sends, Shift+Enter inserts a new line. */
export default function AssistantComposer({ inputId, value, placeholder, notice, isSending, onChange, onSend }: AssistantComposerProps) {
  const canSend = !isSending && value.trim().length > 0;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (canSend) onSend();
  };

  return (
    // Bottom safe-area inset for the full-screen sheet on notched phones.
    <div className="shrink-0 border-t border-warm-border bg-surface-raised csp-static-67e87a56d698">
      <div className="px-4 pb-3 pt-3">
        <div className="flex items-end gap-2 rounded-md border border-warm-border bg-surface-raised py-1 pl-3 pr-1 transition-colors focus-within:border-[var(--color-primary)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <textarea
            id={inputId}
            data-assistant-composer=""
            aria-label="Message to assistant"
            aria-describedby={notice ? `${inputId}-notice` : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            rows={1}
            maxLength={4000}
            className="min-h-9 min-w-0 flex-1 resize-none self-center border-0 bg-transparent px-0 py-2 text-sm text-ink outline-none placeholder:text-neutral-500 csp-static-8209f7e50296"
          />
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            aria-label="Send message"
            className={`interactive mb-px inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-[var(--color-primary)] text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-dark)] lg:size-9 ${DISABLED_CONTROL}`}
          >
            <SendIcon />
          </button>
        </div>
        {notice && <p id={`${inputId}-notice`} className="mt-2 text-2xs text-neutral-500">{notice}</p>}
        <p className="mt-2 text-center text-2xs text-neutral-500">Enter to send · Shift+Enter for a new line</p>
      </div>
    </div>
  );
}
