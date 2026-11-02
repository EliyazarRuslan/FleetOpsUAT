'use client';

import { useMemo, useRef } from 'react';
import { moduleLabel } from './auditLabels';

export interface AuditFilterState {
  module: string;
  action: string;
  user: string;
  q: string;
  from: string;
  to: string;
}

export interface AuditModuleCount {
  module: string;
  count: number;
}

/** Modules shown as chips; the rest fold into the "More modules" select. */
const CHIP_LIMIT = 8;

const ACTIONS = ['CREATE', 'UPDATE', 'DELETE'] as const;

const CONTROL =
  'h-9 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-2.5 text-xs text-ink ' +
  'placeholder:text-neutral-400 focus:border-ink focus:outline-none sm:h-8';

export default function AuditFilterBar({
  filters,
  modules,
  onChange,
  onClear,
}: {
  filters: AuditFilterState;
  modules: readonly AuditModuleCount[];
  onChange: (patch: Partial<AuditFilterState>) => void;
  onClear: () => void;
}) {
  // The active module always earns a chip, even when it sits outside the top N,
  // so a URL-restored filter is never invisible.
  const { chips, rest } = useMemo(() => {
    const top = modules.slice(0, CHIP_LIMIT);
    const active = filters.module
      ? modules.find((m) => m.module === filters.module)
      : undefined;
    const topKeys = new Set(top.map((m) => m.module));
    const promoted = active && !topKeys.has(active.module) ? [...top, active] : top;
    const promotedKeys = new Set(promoted.map((m) => m.module));
    return { chips: promoted, rest: modules.filter((m) => !promotedKeys.has(m.module)) };
  }, [modules, filters.module]);

  const hasFilters =
    Boolean(filters.module || filters.action || filters.user || filters.q || filters.from || filters.to);

  return (
    <div className="space-y-3">
      {/* Module chips — quiet until selected */}
      {modules.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by module">
          <ModuleChip
            label="All modules"
            selected={filters.module === ''}
            onSelect={() => onChange({ module: '' })}
          />
          {chips.map((m) => (
            <ModuleChip
              key={m.module}
              label={moduleLabel(m.module)}
              count={m.count}
              selected={filters.module === m.module}
              onSelect={() => onChange({ module: m.module })}
            />
          ))}
          {rest.length > 0 && (
            <>
              <label className="sr-only" htmlFor="audit-module-more">More modules</label>
              <select
                id="audit-module-more"
                value=""
                onChange={(e) => e.target.value && onChange({ module: e.target.value })}
                className={`${CONTROL} max-w-[10rem]`}
              >
                <option value="">More…</option>
                {rest.map((m) => (
                  <option key={m.module} value={m.module}>
                    {moduleLabel(m.module)} ({m.count})
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="audit-action">Action</label>
        <select
          id="audit-action"
          value={filters.action}
          onChange={(e) => onChange({ action: e.target.value })}
          className={CONTROL}
        >
          <option value="">Any action</option>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>

        <SearchField
          // Remounting on the committed value is how an external reset ("Clear
          // all", or a filter restored from the URL) flows back into the box.
          key={`user:${filters.user}`}
          id="audit-user"
          label="User"
          committed={filters.user}
          placeholder="User name or email"
          className="w-full sm:w-44"
          onCommit={(user) => onChange({ user })}
        />

        <SearchField
          key={`q:${filters.q}`}
          id="audit-q"
          label="Search records and fields"
          committed={filters.q}
          placeholder="Record, field, summary…"
          className="w-full min-w-0 flex-1 sm:w-auto"
          onCommit={(q) => onChange({ q })}
        />

        <div className="flex items-center gap-1.5">
          <label className="sr-only" htmlFor="audit-from">From date</label>
          <input
            id="audit-from"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => onChange({ from: e.target.value })}
            className={CONTROL}
          />
          <span aria-hidden className="text-xs text-neutral-300">–</span>
          <label className="sr-only" htmlFor="audit-to">To date</label>
          <input
            id="audit-to"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => onChange({ to: e.target.value })}
            className={CONTROL}
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={onClear}
            className="interactive rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 hover:text-ink"
          >
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Text filter that commits on Enter or on blur rather than per keystroke —
 * every commit rewrites the URL and refetches, so it waits until the user has
 * finished typing.
 *
 * Deliberately uncontrolled: the DOM owns the in-progress text, so there is no
 * copy of `committed` in state that could go stale. The parent remounts this
 * field via `key` whenever the committed value changes, which re-applies
 * `defaultValue` — that is what makes "Clear all" and a URL-restored filter
 * show up in the box.
 */
function SearchField({
  id,
  label,
  committed,
  placeholder,
  className,
  onCommit,
}: {
  id: string;
  label: string;
  committed: string;
  placeholder: string;
  className?: string;
  onCommit: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const commit = () => {
    const next = inputRef.current?.value.trim() ?? '';
    if (next !== committed) onCommit(next);
  };

  return (
    <>
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input
        ref={inputRef}
        id={id}
        type="search"
        defaultValue={committed}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        // Matches the route's own cap, so an over-long query is impossible
        // rather than a 400.
        maxLength={100}
        placeholder={placeholder}
        title={`${label} — press Enter to apply`}
        className={`${CONTROL} ${className ?? ''}`}
      />
    </>
  );
}

function ModuleChip({
  label,
  count,
  selected,
  onSelect,
}: {
  label: string;
  count?: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`interactive inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
        selected
          ? 'border-inverse bg-inverse font-medium text-on-inverse'
          : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-500 hover:border-[var(--color-primary)] hover:text-ink'
      }`}
    >
      {label}
      {count !== undefined && (
        <span className={selected ? 'text-white/60' : 'text-neutral-300'}>{count}</span>
      )}
    </button>
  );
}
