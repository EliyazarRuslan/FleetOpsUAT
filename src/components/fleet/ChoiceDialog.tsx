'use client';

import type { ReactNode } from 'react';
import Modal from '@/components/ui/modal';
import { cn } from '@/lib/utils';

export interface Choice<V extends string> {
  value: V;
  label: string;
  description: string;
  tone: 'danger' | 'warning' | 'primary';
  icon: ReactNode;
}

const TONE: Record<Choice<string>['tone'], { card: string; badge: string; label: string }> = {
  danger: {
    card: 'border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)]/50 hover:bg-[var(--status-danger-bg)]',
    badge: 'bg-[var(--color-gb-alert)] text-white',
    label: 'text-[var(--status-danger-fg)]',
  },
  warning: {
    card: 'border-[var(--status-warning-fg)]/30 bg-[var(--status-warning-bg)]/50 hover:bg-[var(--status-warning-bg)]',
    badge: 'bg-[var(--color-warning)] text-white',
    label: 'text-[var(--status-warning-fg)]',
  },
  primary: {
    card: 'border-[var(--color-primary)]/40 bg-[var(--color-primary-50)] hover:bg-[var(--color-primary)]/10',
    badge: 'bg-[var(--color-primary)] text-[var(--color-on-primary)]',
    label: 'text-[var(--color-primary-accessible)]',
  },
};

interface ChoiceDialogProps<V extends string> {
  title: string;
  description: ReactNode;
  choices: readonly Choice<V>[];
  onSelect: (value: V) => void;
  onClose: () => void;
}

/** "Pick one" dispatch dialog: each option is a large button; picking it is the action (X cancels). */
export default function ChoiceDialog<V extends string>({ title, description, choices, onSelect, onClose }: ChoiceDialogProps<V>) {
  return (
    <Modal open onClose={onClose} size="sm" title={title} description={description}>
      <div className="grid gap-3">
        {choices.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => onSelect(c.value)}
            // flat-allow: choice button (dialog control)
            className={cn('interactive dashboard-touch flex items-start gap-3 rounded-lg border px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink', TONE[c.tone].card)}
          >
            <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md', TONE[c.tone].badge)} aria-hidden>{c.icon}</span>
            <span className="min-w-0 flex-1">
              <span className={cn('block text-sm font-semibold', TONE[c.tone].label)}>{c.label}</span>
              <span className="mt-0.5 block text-xs text-neutral-600">{c.description}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
