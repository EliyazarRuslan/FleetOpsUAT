'use client';

import { useId, type MouseEvent, type ReactNode } from 'react';
import MobileButton from './MobileButton';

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
  /** A link that goes with the primary's note (e.g. where to fix what blocks it), shown right under it. */
  noteAction?: ReactNode;
}

/** Inline explanation under the actions: why the primary is disabled, else what it changes. */
function primaryNote(primary: StickyPrimaryAction | null | undefined): { text: string; tone: 'reason' | 'effect' } | null {
  const reason = (primary?.disabledReason ?? '').trim();
  if (reason) return { text: reason, tone: 'reason' };
  const effect = (primary?.effect ?? '').trim();
  return effect ? { text: effect, tone: 'effect' } : null;
}

function SecondaryButton({ action, alone }: { action: StickySecondaryAction; alone: boolean }) {
  return (
    <MobileButton
      variant="secondary"
      className={alone ? 'flex-1' : 'min-w-24 shrink-0'}
      loading={action.loading}
      disabled={action.disabled || action.loading}
      onClick={action.onClick}
    >
      {action.label}
    </MobileButton>
  );
}

function PrimaryButton({ action, blocked, describedBy }: { action: StickyPrimaryAction; blocked: boolean; describedBy?: string }) {
  return (
    <MobileButton
      className="min-w-0 flex-1"
      loading={action.loading}
      disabled={blocked || action.disabled || action.loading}
      aria-describedby={describedBy}
      onClick={action.onClick}
    >
      {action.label}
    </MobileButton>
  );
}

/**
 * Bottom action area (phone v2): an optional next-step line, then Save as
 * the flat secondary and the one prominent next action in flat gold.
 * A disabled primary explains itself in visible text (not a tooltip) and the
 * reason is wired to the button with aria-describedby; otherwise the primary
 * can say what it changes. Sticky at the bottom of the shell's scroll area
 * (so it stays reachable when the keyboard opens); the bottom nav under it
 * carries the home-indicator safe area.
 */
export default function StickyActionBar({ primary, secondary, status, children, noteAction }: StickyActionBarProps) {
  const noteId = useId();
  const note = primaryNote(primary);
  const hasButtons = Boolean(primary) || Boolean(secondary);
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] px-4 pt-3 pb-4">
      <div className="mx-auto flex max-w-lg md:max-w-none flex-col gap-2">
        {status && <div className="text-mobile-caption">{status}</div>}
        {children}
        {note && (
          <p
            id={noteId}
            className={
              note.tone === 'reason'
                ? 'text-mobile-caption font-medium text-[var(--status-warning-fg)]'
                : 'text-mobile-caption text-neutral-600 [@media(max-height:700px)]:sr-only'
            }
          >
            {note.text}
          </p>
        )}
        {noteAction}
        {hasButtons && (
          <div className="flex gap-2">
            {secondary && <SecondaryButton action={secondary} alone={!primary} />}
            {primary && (
              <PrimaryButton action={primary} blocked={note?.tone === 'reason'} describedBy={note ? noteId : undefined} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
