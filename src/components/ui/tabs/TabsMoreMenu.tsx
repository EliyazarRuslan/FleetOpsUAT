'use client';

import { useEffect, useRef, useState } from 'react';
import { FOCUS_RING_INSET } from '../controlStates';
import { cn } from '@/lib/utils';
import { TabCount } from './TabButton';
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from './tabStyles';
import type { TabItem } from './types';

interface TabsMoreMenuProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={cn('size-3.5 transition-transform', open && 'rotate-180')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/** "More ▾" trigger holding the tabs that do not fit inline. */
export default function TabsMoreMenu({ items, value, onChange }: TabsMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeInMenu = items.some((t) => t.id === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id: string) => {
    setOpen(false);
    onChange(id);
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        data-pill
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={activeInMenu ? 'true' : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(TAB_BASE, activeInMenu ? TAB_ACTIVE : TAB_IDLE)}
      >
        More
        <Chevron open={open} />
      </button>
      {open && (
        <div role="menu" aria-label="More tabs" className="absolute right-0 top-full z-50 mt-1 min-w-48 rounded-md border border-neutral-200 bg-surface-raised py-1 shadow-[var(--shadow-raised)]">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={item.id === value}
              onClick={() => pick(item.id)}
              className={cn(
                'dashboard-touch flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm focus-visible:bg-neutral-50', FOCUS_RING_INSET,
                item.id === value ? 'bg-neutral-100 font-semibold text-ink' : 'text-neutral-600 hover:bg-neutral-50',
              )}
            >
              <span className="truncate">{item.label}</span>
              <TabCount item={item} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
