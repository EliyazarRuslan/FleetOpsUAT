'use client';

import Button from './Button';

interface SaveBarProps {
  /** Number of pending field edits (auto-save flushes them shortly). */
  count: number;
  saving: boolean;
  error?: string | null;
  /** Retry failed edits without asking the user to re-enter them. */
  onSave?: () => void;
  onDiscard?: () => void;
  /**
   * 'auto' (default): auto-save feedback, as before.
   * 'staged': edits are held until the user presses Save; Discard reverts.
   */
  mode?: 'auto' | 'staged';
  /** 'floating' (default) pins the bar to the viewport; 'inline' renders in flow (dialog footers). */
  placement?: 'floating' | 'inline';
}

const FLOATING_CLS =
  'animate-slide-up fixed right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-4 py-2 shadow-[var(--shadow-overlay)] group-data-[assistant=docked]/shell:right-[calc(var(--assistant-panel-width)+1rem)] csp-static-da00adfdee1b'; // steps clear of the docked assistant; static class holds the bottom offset (strict CSP)
const INLINE_CLS = 'flex flex-wrap items-center gap-2';

function stagedLabel(count: number, saving: boolean, error: string | null | undefined): string {
  if (saving) return 'Saving…';
  if (error) return error;
  return `${count} unsaved change${count === 1 ? '' : 's'}`;
}

/** Status dot + text shared by the staged bar. */
function StagedStatus({ failed, saving, label }: { failed: boolean; saving: boolean; label: string }) {
  const textCls = failed ? 'text-[var(--status-danger-fg)]' : 'text-[var(--color-primary-accessible)]';
  return (
    <span className="mr-auto flex min-w-0 items-center gap-2">
      <span
        className={`size-2 shrink-0 rounded-full ${failed ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'} ${saving ? 'animate-pulse' : ''}`}
        aria-hidden="true"
      />
      <span className={`min-w-0 break-words text-xs font-semibold ${textCls}`}>{label}</span>
    </span>
  );
}

const PLACEMENT = {
  floating: { className: FLOATING_CLS },
  inline: { className: INLINE_CLS },
} as const;

/** Staged-changes bar: "N unsaved changes" + Discard + Save. Hidden while clean. */
function StagedSaveBar({ count, saving, error, onSave, onDiscard, placement = 'floating' }: SaveBarProps) {
  if (count === 0 && !saving) return null;
  const failed = Boolean(error) && !saving;
  return (
    <div {...PLACEMENT[placement]} role={failed ? 'alert' : 'status'} aria-live="polite">
      <StagedStatus failed={failed} saving={saving} label={stagedLabel(count, saving, error)} />
      {onDiscard && (
        <Button variant="command" size="md" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
      )}
      {onSave && (
        <Button size="md" onClick={onSave} loading={saving} disabled={saving || count === 0}>
          Save changes
        </Button>
      )}
    </div>
  );
}

export default function SaveBar(props: SaveBarProps) {
  if (props.mode === 'staged') return <StagedSaveBar {...props} />;
  return <AutoSaveBar {...props} />;
}

function AutoSaveBar({ count, saving, error, onSave }: SaveBarProps) {
  if (count === 0 && !saving) return null;

  return (
    <div
      className={FLOATING_CLS}
      role={error && !saving ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span
        className={`size-2 shrink-0 rounded-full ${error && !saving ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'} ${saving ? 'animate-pulse' : ''}`}
        aria-hidden="true"
      />
      <span className={`text-xs font-semibold ${error && !saving ? 'text-[var(--status-danger-fg)]' : 'text-[var(--color-primary-accessible)]'}`}>
        {saving ? 'Saving…' : error || 'Auto-saving…'}
      </span>
      {error && !saving && onSave && (
        <button type="button" onClick={onSave} className="interactive min-h-11 shrink-0 rounded-md border border-[var(--color-warm-border)] px-3 text-xs font-semibold text-ink">
          Retry
        </button>
      )}
    </div>
  );
}
