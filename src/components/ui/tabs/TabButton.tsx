'use client';

import { fmtNumber } from '@/lib/format/number';
import { cn } from '@/lib/utils';
import type { TabItem } from './types';
import { COUNT_TONE, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from './tabStyles';

export function TabCount({ item }: { item: TabItem }) {
  if (item.count == null) return null;
  const tone = item.count > 0 && item.countTone ? item.countTone : 'neutral';
  return (
    <span className={cn('min-w-5 rounded-md px-1.5 text-center text-xs font-semibold tabular-nums', COUNT_TONE[tone])}>
      {fmtNumber(item.count)}
    </span>
  );
}

interface TabButtonProps {
  item: TabItem;
  active: boolean;
  onSelect: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  /** Hidden measuring copy: not focusable, not announced. */
  measuring?: boolean;
}

export default function TabButton({ item, active, onSelect, onKeyDown, measuring }: TabButtonProps) {
  return (
    <button
      type="button"
      role={measuring ? undefined : 'tab'}
      aria-selected={measuring ? undefined : active}
      tabIndex={measuring ? -1 : active ? 0 : -1}
      data-pill
      data-tab-id={measuring ? undefined : item.id}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(TAB_BASE, active ? TAB_ACTIVE : TAB_IDLE)}
    >
      {item.icon && <span aria-hidden className="inline-flex size-4 items-center">{item.icon}</span>}
      {item.label}
      <TabCount item={item} />
    </button>
  );
}
