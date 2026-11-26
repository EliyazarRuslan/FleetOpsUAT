'use client';

import { useId, type MouseEvent, type ReactNode } from 'react';
import Button from '@/components/ui/Button';

export interface StickyPrimaryAction {
  label: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  loading?: boolean;
  /** When set, the action is disabled and this sentence is shown inline. */
  disabledReason?: string | null;
  /** Disabled without a reason of its own — e.g. another action is in flight. */
  disabled?: boolean;
  /** What pressing it changes, e.g. "Completes your visit only — the job stays open." */
  effect?: string | null;
}

export interface StickySecondaryAction {
  label: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
}

interface StickyActionBarProps {
  /** The one next action. Omit for read-only views (review mode, finished work). */
  primary?: StickyPrimaryAction | null;
  /** Optional secondary, typically Save. */
  secondary?: StickySecondaryAction | null;
  /** Optional status line above the buttons (e.g. "Saved on this phone"). */
  status?: ReactNode;
  /** Less-common actions for this state, shown small above the main row. */
  children?: ReactNode;
}

/** Inline explanation under the actions: why the primary is disabled, else what it changes. */
function primaryNote(primary: StickyPrimaryAction | null | undefined): { text: string; tone: 'reason' | 'effect' } | null {
  const reason = (primary?.disabledReason ?? '').trim();
  if (reason) return { text: reason, tone: 'reason' };
  const effect = (primary?.effect ?? '').trim();
  return effect ? { text: effect, tone: 'effect' } : null;
}

function SecondaryButton({ action }: { action: StickySecondaryAction }) {
  return (
    <Button
      variant="command"
      size="lg"
      className="flex-1 text-mobile-body"
      loading={action.loading}
      disabled={action.disabled || action.loading}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}

function PrimaryButton({ action, blocked, describedBy }: { action: StickyPrimaryAction; blocked: boolean; describedBy?: string }) {
  return (
    <Button
      size="lg"
      className="flex-[2] text-mobile-body font-semibold"
      loading={action.loading}
      disabled={blocked || action.disabled || action.loading}
      aria-describedby={describedBy}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}

/**
 * Bottom action area: one prominent next action plus an optional secondary.
 * A disabled primary explains itself in visible text (not a tooltip) and the
 * reason is wired to the button with aria-describedby; otherwise the primary
 * can say what it changes. Sticky inside the scroll container (so it stays
 * reachable when the keyboard opens) and padded for the home-indicator safe
 * area.
 */
export default function StickyActionBar({ primary, secondary, status, children }: StickyActionBarProps) {
  const noteId = useId();
  const note = primaryNote(primary);
  const hasButtons = Boolean(primary) || Boolean(secondary);
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto flex max-w-lg md:max-w-none flex-col gap-2">
        {status && <div className="text-mobile-support">{status}</div>}
        {children}
        {note && (
          <p
            id={noteId}
            className={
              note.tone === 'reason'
                ? 'text-mobile-support font-medium text-[var(--color-warning)]'
                : 'text-mobile-support text-neutral-600'
            }
          >
            {note.text}
          </p>
        )}
        {hasButtons && (
          <div className="flex gap-2">
            {secondary && <SecondaryButton action={secondary} />}
            {primary && (
              <PrimaryButton action={primary} blocked={note?.tone === 'reason'} describedBy={note ? noteId : undefined} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
