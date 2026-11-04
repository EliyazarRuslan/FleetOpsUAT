'use client';

import { useEffect } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { optionId, RETRY_LABEL, type OptionGroup, type SearchOption } from './search-options';

interface SearchResultsListProps {
  listId: string;
  groups: OptionGroup[];
  activeKey: string | null;
  busy: boolean;
  onSelect: (option: SearchOption) => void;
  onHover: (key: string) => void;
}

const OPTION_CLASS =
  'cursor-pointer border-l-2 border-transparent px-3 py-2 text-sm text-ink aria-selected:border-[var(--color-primary)] aria-selected:bg-[var(--color-primary-50)] aria-selected:text-[var(--color-primary-accessible)]';

function OptionBody({ option }: { option: SearchOption }) {
  if (option.kind === 'page') return <>{option.label}</>;
  if (option.kind === 'retry') return <span className="font-semibold">{RETRY_LABEL}</span>;
  const { hit } = option;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{hit.primary}</span>
        {hit.secondary.length > 0 && (
          <span className="text-neutral-500"> {hit.secondary.join(' · ')}</span>
        )}
      </span>
      {hit.status && <StatusBadge tone={hit.status.tone} size="sm">{hit.status.label}</StatusBadge>}
    </span>
  );
}

/**
 * Grouped listbox for the top-bar search. Focus stays in the input
 * (aria-activedescendant), so the active option is marked by aria-selected
 * and scrolled into view here.
 */
export function SearchResultsList({ listId, groups, activeKey, busy, onSelect, onHover }: SearchResultsListProps) {
  const activeId = (() => {
    for (const g of groups) {
      const i = g.options.findIndex((o) => o.key === activeKey);
      if (i >= 0) return optionId(listId, g.key, i);
    }
    return null;
  })();

  useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  return (
    <div id={listId} role="listbox" aria-label="Search results" aria-busy={busy} className="max-h-96 overflow-y-auto">
      {groups.map((g) => {
        const headingId = `${listId}-g-${g.key}`;
        return (
          <div key={g.key} role="group" aria-labelledby={headingId}>
            <div id={headingId} role="presentation" className="label-eyebrow px-3 pb-1 pt-2 text-3xs text-neutral-500">
              {g.label}
            </div>
            {g.options.map((o, i) => (
              <div
                key={o.key}
                id={optionId(listId, g.key, i)}
                role="option"
                aria-selected={o.key === activeKey}
                onMouseDown={(event) => { event.preventDefault(); onSelect(o); }}
                onMouseEnter={() => onHover(o.key)}
                className={OPTION_CLASS}
              >
                <OptionBody option={o} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
