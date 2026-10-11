'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';

export interface ExportMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Tooltip, e.g. why the item is unavailable. */
  title?: string;
}

function DownloadIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
    </svg>
  );
}

/** Close on outside click and Escape (Escape returns focus to the trigger). */
function useMenuDismiss(
  open: boolean,
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
  rootRef: React.RefObject<HTMLDivElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen, rootRef, triggerRef]);
}

/**
 * The page's one "Export" action: a menu of the formats on offer. Mirrors
 * the shared ExportButton, but its items run a handler instead of linking to
 * /api/export/{type} (the payroll template is a fetched per-person download).
 */
export default function IncentivesExportMenu({ items, disabled, title }: { items: ExportMenuItem[]; disabled?: boolean; title?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useMenuDismiss(open, setOpen, rootRef, triggerRef);

  return (
    <div ref={rootRef} className="relative">
      <Button
        ref={triggerRef}
        variant="command"
        size="sm"
        icon={<DownloadIcon />}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title={title}
        onClick={() => setOpen((v) => !v)}
      >
        Export
      </Button>
      {open && (
        <ul role="menu" aria-label="Export formats" className="absolute right-0 top-full z-50 mt-1 w-72 rounded-lg border border-[var(--color-warm-border)] bg-white py-1 shadow-raised">
          {items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                  item.onSelect();
                }}
                className="block w-full px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 focus-visible:bg-neutral-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:text-neutral-300"
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
