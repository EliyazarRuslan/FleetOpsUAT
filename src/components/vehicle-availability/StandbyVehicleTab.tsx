'use client';

import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { PlateCell, TruncCell } from '@/components/ui/table';
import { displayPerson } from '@/lib/format/person';
import { STANDBY_CATEGORIES, STANDBY_UNCATEGORISED } from '@/lib/standbyVehicles';
import CollapseAllButton from './CollapseAllButton';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { displayText } from './helpers';

interface StandbyRow {
  id: number;
  vehicleNo: string;
  source: string | null;
  category: string | null;
  addedBy: string | null;
  createdAt: string;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  location: string | null;
  currentTab: string | null;
}

const TAB_LABEL: Record<string, string> = {
  pool: 'Replacement pool',
  CLOSE_RENTAL: 'Close rental',
  AVAILABLE: 'Available / ST / TD / Workshop',
  LOUST: 'LOUST',
  LONG_TERM: 'Long term',
};

/** Inline regroup select — moves the entry to another band immediately. */
function CategorySelect({ row }: { row: StandbyRow }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (category: string) => {
      const res = await fetch('/api/standby-vehicles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, category }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Regroup failed');
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Regroup failed');
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] }),
    onError: (err: Error) => toast.error(err.message),
  });

  const current = row.category?.trim() ?? '';
  const options: string[] = [...STANDBY_CATEGORIES];
  if (current && !options.includes(current)) options.unshift(current);

  return (
    <select
      value={current}
      aria-label={`Group for ${row.vehicleNo}`}
      disabled={mutation.isPending}
      onChange={(e) => {
        if (e.target.value !== current) mutation.mutate(e.target.value);
      }}
      className="h-6 w-full min-w-[7rem] max-w-[11rem] rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
    >
      {!current && <option value="">{STANDBY_UNCATEGORISED}</option>}
      {options.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

/** Model with the colour beneath — truncated, full text on hover. */
function ModelColour({ row }: { row: StandbyRow }) {
  return (
    <>
      <TruncCell text={displayText(row.makeModel)} className="max-w-[9rem] text-neutral-600 min-[1400px]:max-w-[14rem]" />
      {row.colour?.trim() && <TruncCell text={row.colour} className="max-w-[9rem] text-neutral-400 min-[1400px]:max-w-[14rem]" />}
    </>
  );
}

function Band({ name, count, open, onToggle }: { name: string; count: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="interactive flex w-full items-center gap-3 group-band px-4 py-2 text-left"
    >
      <span className="group-band-label">{name}</span>
      <span className="group-band-count">{count}</span>
      <svg
        className={`ml-auto size-3 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

/**
 * Standby Vehicle — a shared view-only list of vehicles flagged via the
 * "Standby Veh" dropdown on the other tabs, grouped into the workbook's
 * band categories. Vehicles stay in their own register; "Clear" empties
 * the whole list so a fresh selection can start.
 */
/** Plate filter for the universal search — standby is a small pointer list, so client-side. */
function matchesPlate(rows: StandbyRow[], q: string): StandbyRow[] {
  const needle = q.trim().toUpperCase();
  if (!needle) return rows;
  return rows.filter((r) => r.vehicleNo.toUpperCase().includes(needle));
}

/** Empty-state copy: nothing on the list at all vs. a universal-search miss. */
function standbyEmptyCopy(filteredOut: boolean, q: string): { title: string; description: string } {
  if (filteredOut) {
    return {
      title: 'No standby vehicle matches',
      description: `Nothing on the standby list matches "${q.trim()}". Check the "Found in" strip above for other tabs.`,
    };
  }
  return {
    title: 'No standby vehicles selected',
    description: 'Use the "Standby Veh" dropdown on any vehicle in the other tabs to build today\u2019s list \u2014 the group you pick becomes its band here.',
  };
}

function StandbyHeaderBar({
  isLoading,
  count,
  allCollapsed,
  onCollapseAll,
  onExpandAll,
  clearing,
  onClear,
}: {
  isLoading: boolean;
  count: number;
  allCollapsed: boolean;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  clearing: boolean;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="mr-auto text-xs text-neutral-500">
        {isLoading ? '—' : `${count} vehicle${count === 1 ? '' : 's'} on standby`} · vehicles stay in
        their own tab; this is a shared view
      </span>
      <CollapseAllButton allCollapsed={allCollapsed} onCollapseAll={onCollapseAll} onExpandAll={onExpandAll} />
      <Button variant="secondary" size="md" disabled={clearing || count === 0} onClick={onClear}>
        {clearing ? 'Clearing…' : 'Clear'}
      </Button>
    </div>
  );
}

export default function StandbyVehicleTab({ q = '' }: { q?: string }) {
  const queryClient = useQueryClient();
  // Per-user persisted collapse state (each login keeps its own layout).
  const { collapsed, toggle, collapseAll, expandAll } = useCollapsedGroups('standby');

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: StandbyRow[] }>({
    queryKey: ['standby-vehicles'],
    queryFn: async () => {
      const res = await fetch('/api/standby-vehicles');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
  });

  const [confirmClear, setConfirmClear] = useState(false);
  const clear = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/standby-vehicles', { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Clear failed');
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Clear failed');
      return json.data as { cleared: number };
    },
    onSuccess: (d) => {
      toast.success(`Standby list cleared (${d.cleared} vehicle${d.cleared === 1 ? '' : 's'})`);
      queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const allRows = useMemo(() => data?.data ?? [], [data]);
  const rows = useMemo(() => matchesPlate(allRows, q), [allRows, q]);
  const filteredOut = allRows.length > 0 && rows.length === 0;

  // Group into workbook band order; unknown categories after, Uncategorised last.
  const groups = useMemo(() => {
    const map = new Map<string, StandbyRow[]>();
    for (const r of rows) {
      const key = r.category?.trim() || STANDBY_UNCATEGORISED;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    const order = STANDBY_CATEGORIES as readonly string[];
    const rank = (name: string) => {
      if (name === STANDBY_UNCATEGORISED) return order.length + 1;
      const i = order.indexOf(name);
      return i === -1 ? order.length : i;
    };
    return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  }, [rows]);

  return (
    <div className="space-y-4">
      <StandbyHeaderBar
        isLoading={isLoading}
        count={rows.length}
        allCollapsed={groups.length > 0 && groups.every(([name]) => collapsed.has(name))}
        onCollapseAll={() => collapseAll(groups.map(([name]) => name))}
        onExpandAll={expandAll}
        clearing={clear.isPending}
        onClear={() => setConfirmClear(true)}
      />
      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => clear.mutate(undefined, { onSettled: () => setConfirmClear(false) })}
        variant="danger"
        title="Clear the whole Standby Vehicle list?"
        description="Vehicles stay in their own tabs."
        confirmLabel="Clear list"
        loading={clear.isPending}
      />

      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load the standby list"
          description="Something went wrong while fetching standby vehicles."
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : isLoading ? (
        <output aria-busy className="card block space-y-3 p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-4 w-40 rounded" />
              <Skeleton className="h-4 flex-1 rounded" />
            </div>
          ))}
        </output>
      ) : rows.length === 0 ? (
        <EmptyState {...standbyEmptyCopy(filteredOut, q)} />
      ) : (
        <div className="card overflow-hidden">
          {/* Desktop */}
          <div className="crm-list-table rt-scroll hidden md:block">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="label-th p-3 text-left">Vehicle</th>
                  {/* Width tiers so the list fits its card from 1024px: below 1400px the
                      model and colour stack under the plate; colour always sits under the
                      model, and "added by" under the location (no expanded row here). */}
                  <th className="label-th hidden p-3 text-left min-[1400px]:table-cell">Model · colour</th>
                  <th className="label-th p-3 text-left">Status</th>
                  <th className="label-th p-3 text-left">Group</th>
                  <th className="label-th p-3 text-left">Current tab</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Location · added by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {groups.map(([name, groupRows]) => (
                  <Fragment key={name}>
                    <tr>
                      <td colSpan={6} className="p-0">
                        <Band name={name} count={groupRows.length} open={!collapsed.has(name)} onToggle={() => toggle(name)} />
                      </td>
                    </tr>
                    {!collapsed.has(name) && groupRows.map((r) => (
                      <tr key={r.id} className="transition-colors hover:bg-[var(--color-muted-bg)]">
                        <td className="px-3 py-2.5">
                          <PlateCell plate={r.vehicleNo} className="font-semibold" />
                          <span className="block min-[1400px]:hidden"><ModelColour row={r} /></span>
                        </td>
                        <td className="hidden px-3 py-2.5 min-[1400px]:table-cell"><ModelColour row={r} /></td>
                        <td className="px-3 py-2.5">
                          {r.status?.trim() ? (
                            <StatusBadge status={r.status} size="sm" />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <CategorySelect row={r} />
                        </td>
                        <td className="px-3 py-2.5 text-neutral-600">
                          {r.currentTab ? TAB_LABEL[r.currentTab] ?? r.currentTab : '—'}
                        </td>
                        <td className="hidden px-3 py-2.5 lg:table-cell">
                          <TruncCell text={r.location} className="max-w-[8rem] text-neutral-600 xl:max-w-[12rem]" />
                          {r.addedBy?.trim() && (
                            <TruncCell text={`Added by ${displayPerson(r.addedBy)}`} className="mt-0.5 max-w-[8rem] text-neutral-500 xl:max-w-[12rem]" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden">
            {groups.map(([name, groupRows]) => (
              <div key={name}>
                <Band name={name} count={groupRows.length} open={!collapsed.has(name)} onToggle={() => toggle(name)} />
                {!collapsed.has(name) && (
                <div className="divide-y divide-neutral-100">
                  {groupRows.map((r) => (
                    <div key={r.id} className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <PlateCell plate={r.vehicleNo} className="font-semibold" />
                        {r.status?.trim() && <StatusBadge status={r.status} size="sm" />}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-neutral-500">
                        {[displayText(r.makeModel), r.currentTab ? TAB_LABEL[r.currentTab] ?? r.currentTab : null]
                          .filter((v) => v && v !== '—')
                          .join(' · ') || '—'}
                      </p>
                      <div className="mt-1.5">
                        <CategorySelect row={r} />
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
