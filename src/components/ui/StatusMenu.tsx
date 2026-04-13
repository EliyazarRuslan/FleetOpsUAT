'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface MenuOption {
  value: string;
  label: string;
}

interface StatusMenuProps {
  /** Currently selected status value */
  value: string;
  /** Display label for the current value (with badge tone) */
  trigger: React.ReactNode;
  options: MenuOption[];
  onSelect: (value: string) => void;
  disabled?: boolean;
  isLoading?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Accessible status changer.
 *
 * Renders a button with a visible chevron showing the current status.
 * On click/Enter/Space, opens a listbox popover.
 * Keyboard: Arrow keys navigate options, Enter selects, Escape closes.
 */
export default function StatusMenu({
  value, trigger, options, onSelect, disabled, isLoading, ariaLabel, className,
}: StatusMenuProps) {
  const [open, setOpen] = useState(false);
  const initialIdx = options.findIndex((o) => o.value === value);
  const [activeIdx, setActiveIdx] = useState(initialIdx >= 0 ? initialIdx : 0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // activeIdx initialized inside the popover via key={open} reset (see below)

  function handleKey(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const selected = options[activeIdx];
      if (selected) {
        onSelect(selected.value);
        setOpen(false);
        triggerRef.current?.focus();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIdx(options.length - 1);
    }
  }

  if (isLoading) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-500">
        <span className="h-3 w-3 animate-spin rounded-full border border-neutral-400 border-t-transparent" />
        Saving…
      </span>
    );
  }

  if (disabled || options.length === 0) {
    return <span className={cn('inline-block', className)}>{trigger}</span>;
  }

  return (
    <div className={cn('relative inline-block', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={handleKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel ?? 'Change status'}
        className="inline-flex items-center gap-1 rounded-full hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        {trigger}
        <svg className="h-3 w-3 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <ul
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel ?? 'Status options'}
          tabIndex={-1}
          onKeyDown={handleKey}
          className="absolute right-0 top-full z-50 mt-1 min-w-[180px] max-w-xs rounded-xl border border-neutral-200 bg-white py-1 shadow-lg"
        >
          {options.map((opt, i) => {
            const selected = opt.value === value;
            const active = i === activeIdx;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onSelect(opt.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onMouseEnter={() => setActiveIdx(i)}
                className={cn(
                  'cursor-pointer px-3 py-2 text-sm flex items-center gap-2',
                  active && !selected && 'bg-neutral-50',
                  selected && 'bg-neutral-100 font-medium text-charcoal',
                  !active && !selected && 'text-neutral-600',
                )}
              >
                {selected && (
                  <svg className="h-3.5 w-3.5 shrink-0 text-charcoal" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
                <span className={cn(!selected && 'pl-[1.375rem]')}>{opt.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
