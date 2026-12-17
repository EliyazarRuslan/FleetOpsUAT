'use client';

import { DISABLED_CONTROL, FOCUS_RING, FOCUS_RING_INSET } from '../controlStates';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { CspDiv } from '@/components/security/Csp';

export interface RowAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Destructive items render red. */
  danger?: boolean;
  /** 'pastel' = soft apricot fill for the row's call to action (e.g. Assign). Primary button only. */
  tone?: 'pastel';
  /** Draw a divider above this item. */
  separated?: boolean;
  /** Screen-reader name when the visible label is too terse, e.g. "Close case for SNC1". */
  ariaLabel?: string;
}

interface RowActionsProps {
  /** The one visible action. Omit for a menu-only row. */
  primary?: RowAction;
  /** Everything else, behind "⋮". */
  items?: RowAction[];
  /** Names the row for screen readers, e.g. "Actions for SNC8690Z". */
  ariaLabel: string;
  /** Desktop sizes are 32px for rows and 36px for record toolbars. */
  size?: 'row' | 'toolbar';
}

const MENU_WIDTH = 200;
const BUTTON = cn(
  'inline-flex items-center md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 whitespace-nowrap rounded-md border border-[var(--color-control-border)] bg-surface-raised font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-accessible)]',
  FOCUS_RING,
  DISABLED_CONTROL,
);
/** Overrides BUTTON's neutral fill for a primary action with tone 'pastel'. */
const PASTEL = 'border-[var(--color-pastel-action-border)] bg-[var(--color-pastel-action-bg)] text-[var(--color-primary-accessible)] hover:bg-[var(--color-pastel-action-hover-bg)]';
const SIZE = {
  row: { base: 'min-h-11 min-w-11 md:h-8 md:min-h-8 md:min-w-8 text-xs', kebab: 'md:w-8' },
  toolbar: { base: 'min-h-11 min-w-11 md:h-9 md:min-h-9 md:min-w-9 text-sm text-neutral-700', kebab: 'md:w-9' },
} as const;

function KebabIcon() {
  return (
    <svg className="size-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden>
      <circle cx="10" cy="4" r="1.5" />
      <circle cx="10" cy="10" r="1.5" />
      <circle cx="10" cy="16" r="1.5" />
    </svg>
  );
}

/** Close the open menu on scroll, resize or a click outside it. */
function useDismiss(
  open: boolean,
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
  triggerRef: React.RefObject<HTMLElement | null>,
  menuRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) close();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('mousedown', onDoc);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [open, setOpen, triggerRef, menuRef]);
}

function MenuItem({ action, onPick }: { action: RowAction; onPick: (a: RowAction) => void }) {
  return (
    <>
      {action.separated && <div className="my-1 border-t border-neutral-100" />}
      <button
        type="button"
        role="menuitem"
        disabled={action.disabled}
        aria-label={action.ariaLabel}
        title={action.disabled ? action.ariaLabel : undefined}
        onClick={() => onPick(action)}
        className={cn(
          'block min-h-11 w-full px-3 py-2 text-left md:pointer-fine:min-h-0 text-sm focus-visible:bg-neutral-100',
          FOCUS_RING_INSET,
          DISABLED_CONTROL, 'disabled:border-transparent disabled:bg-transparent',
          action.danger ? 'text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]' : 'text-neutral-600 hover:bg-neutral-50 hover:text-ink',
        )}
      >
        {action.label}
      </button>
    </>
  );
}

/**
 * Row actions, Settings-style: at most one visible action plus a "⋮" menu
 * with the rest. The menu is portaled so sticky/overflow table cells can't
 * clip it; it closes on Escape, outside click, scroll and selection.
 */
export default function RowActions({ primary, items = [], ariaLabel, size = 'row' }: RowActionsProps) {
  const sz = SIZE[size];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(open, setOpen, triggerRef, menuRef);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - 8);
    setPos({ top: rect.bottom + 4, left });
  }, [open]);

  const pick = (action: RowAction) => {
    setOpen(false);
    triggerRef.current?.focus();
    action.onClick();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      {primary && (
        <button type="button" onClick={primary.onClick} disabled={primary.disabled} aria-label={primary.ariaLabel} className={cn(BUTTON, sz.base, 'px-2.5', primary.tone === 'pastel' && PASTEL)}>
          {primary.label}
        </button>
      )}
      {items.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
          className={cn(BUTTON, sz.base, sz.kebab, 'justify-center')}
        >
          <KebabIcon />
        </button>
      )}
      {open && pos && createPortal(
        <CspDiv
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          onKeyDown={onMenuKey}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: MENU_WIDTH }}
          className="z-[80] rounded-md border border-neutral-200 bg-surface-overlay py-1 shadow-[var(--shadow-raised)]"
        >
          {items.map((action) => <MenuItem key={action.label} action={action} onPick={pick} />)}
        </CspDiv>,
        document.body,
      )}
    </div>
  );
}
