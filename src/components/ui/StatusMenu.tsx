'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import Spinner from './spinner';
import { bindViewportClose } from './listboxMenu';
import { CspUl } from '@/components/security/Csp';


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
  /** Menu width in px (default 200); widen so long labels never clip. */
  menuWidth?: number;
}

/**
 * Accessible status changer.
 *
 * Renders a button with a visible chevron showing the current status.
 * On click/Enter/Space, opens a listbox popover.
 * Keyboard: Arrow keys navigate options, Enter selects, Escape closes.
 */
export default function StatusMenu({
  value, trigger, options, onSelect, disabled, isLoading, ariaLabel, className, menuWidth = 200,
}: StatusMenuProps) {
  const [open, setOpen] = useState(false);
  const initialIdx = options.findIndex((o) => o.value === value);
  const [activeIdx, setActiveIdx] = useState(initialIdx >= 0 ? initialIdx : 0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight?: number; up?: boolean } | null>(null);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  // SSR-safe portal mount flag.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate before createPortal
  useEffect(() => { setMounted(true); }, []); // react-doctor-disable-line react-doctor/rendering-hydration-no-flicker react-doctor/no-initialize-state -- SSR-safe portal gate: server renders null, `mounted` flips after hydration so the listbox portals client-side only; the extra mount render is intentional

  // Position the portaled menu flush under the trigger, clamped inside viewport.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const margin = 8;
    // Right-align under trigger by default, then clamp to viewport.
    let left = rect.right - menuWidth;
    if (left < margin) left = margin;
    if (left + menuWidth > window.innerWidth - margin) {
      left = window.innerWidth - menuWidth - margin;
    }
    // Long lists stay inside the viewport: cap the height and open upwards
    // when there is more room above the trigger than below it.
    const below = window.innerHeight - rect.bottom - margin - 4;
    const above = rect.top - margin - 4;
    const up = below < 240 && above > below;
    setPos(up
      ? { top: rect.top - 4, left, width: menuWidth, maxHeight: above, up }
      : { top: rect.bottom + 4, left, width: menuWidth, maxHeight: below });
  }, [open, menuWidth]);

  useEffect(() => {
    if (!open) return;
    return bindViewportClose({
      getTrigger: () => triggerRef.current,
      getMenu: () => menuRef.current,
      onClose: () => setOpen(false),
    });
  }, [open]);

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
      <span className="inline-flex items-center gap-1.5 rounded-sm bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold text-neutral-500">
        <Spinner size="sm" className="size-3 border" />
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
        className="dashboard-touch inline-flex items-center gap-1 rounded-sm hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        {trigger}
        <svg className="size-3 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && mounted && pos && createPortal(
        // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA APG listbox pattern; full keyboard support on trigger + options, no native drop-in element
        <CspUl
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel ?? 'Status options'}
          tabIndex={-1}
          onKeyDown={handleKey}
          style={{
            position: 'fixed',
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight,
            overflowY: 'auto',
            ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
          }}
          className="z-[80] rounded-md bg-surface-overlay p-1.5 shadow-[0_2px_8px_rgba(28,28,30,0.06),0_16px_40px_rgba(28,28,30,0.14)] ring-1 ring-[var(--color-overlay-ring)]"
        >
          {options.map((opt, i) => {
            const selected = opt.value === value;
            const active = i === activeIdx;
            return (
              // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- option within the APG listbox above
              <li
                key={opt.value}
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onSelect(opt.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }
                }}
                onMouseEnter={() => setActiveIdx(i)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                  selected
                    ? 'bg-[var(--color-primary-50)] font-semibold text-ink'
                    : active
                      ? 'bg-[var(--color-muted-bg)] text-ink'
                      : 'text-neutral-600',
                )}
              >
                <span className="truncate">{opt.label}</span>
                {selected && (
                  <svg className="size-4 shrink-0 text-[var(--color-primary-accessible)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </li>
            );
          })}
        </CspUl>,
        document.body,
      )}
    </div>
  );
}
