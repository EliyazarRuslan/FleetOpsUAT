'use client';

import { cn } from '@/lib/utils';
import TabButton from './TabButton';
import TabsMoreMenu from './TabsMoreMenu';
import { TAB_BASE, TAB_TRACK } from './tabStyles';
import type { TabItem } from './types';
import { useTabOverflow } from './useTabOverflow';

interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Accessible name for the tab list, e.g. "Fleet sections". */
  ariaLabel: string;
  className?: string;
}

/** Move focus + selection to the neighbouring visible tab on arrow keys. */
function useArrowKeys<T extends string>(order: T[], value: T, onChange: (id: T) => void) {
  return (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = order[(order.indexOf(value) + step + order.length) % order.length];
    onChange(next);
    const list = e.currentTarget.parentElement;
    requestAnimationFrame(() => list?.querySelector<HTMLElement>(`[data-tab-id="${next}"]`)?.focus());
  };
}

/**
 * The one tab style: segmented pills on a light track. Tabs that do not fit
 * the available width collapse into a "More" menu; the active tab always
 * stays inline.
 */
export default function Tabs<T extends string>({ items, value, onChange, ariaLabel, className }: TabsProps<T>) {
  const activeIndex = Math.max(0, items.findIndex((t) => t.id === value));
  const { trackRef, measureRef, split } = useTabOverflow(items.length, activeIndex);
  const visible = split.visible.map((i) => items[i]).filter(Boolean);
  const overflow = split.overflow.map((i) => items[i]).filter(Boolean);
  const onKeyDown = useArrowKeys(visible.map((t) => t.id), value, onChange);

  return (
    <div ref={trackRef} className={cn('relative min-w-0', className)}>
      <div data-pill className={cn('inline-flex max-w-full items-center gap-1', TAB_TRACK)}>
        <div role="tablist" aria-label={ariaLabel} className="flex min-w-0 items-center gap-1">
          {visible.map((item) => (
            <TabButton key={item.id} item={item} active={item.id === value} onSelect={() => onChange(item.id)} onKeyDown={onKeyDown} />
          ))}
        </div>
        {overflow.length > 0 && <TabsMoreMenu items={overflow} value={value} onChange={(id) => onChange(id as T)} />}
      </div>
      {/* Off-screen measuring copy: every tab + the More trigger, in order.
          Clipped to a zero-height box so its full width never widens the page. */}
      <div aria-hidden className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
        <div ref={measureRef} className="flex w-max gap-1 whitespace-nowrap">
          {items.map((item) => (
            <TabButton key={item.id} item={item} active={false} onSelect={() => undefined} measuring />
          ))}
          <span className={TAB_BASE}>More ▾</span>
        </div>
      </div>
    </div>
  );
}
