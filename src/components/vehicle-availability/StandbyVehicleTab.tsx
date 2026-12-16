'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Select from '@/components/ui/Select';
import TablePager from '@/components/ui/TablePager';
import { toast } from '@/components/ui/Toast';
import { PlateCell, TruncCell } from '@/components/ui/table';
import { usePagedRows } from '@/components/ui/table/usePagedRows';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { fmtCount } from '@/lib/format/number';
import { STANDBY_CATEGORIES } from '@/lib/standbyVehicles';
import CategoryBandLabel from './CategoryBandLabel';
import CollapseAllButton from './CollapseAllButton';
import ReplacementsTabFrame from './ReplacementsTabFrame';
import { VehicleStatusBadge } from './StatusPicker';
import { displayText } from './helpers';
import { STANDBY_TAB_LABEL, groupStandby, matchesPlate, type StandbyRow } from './standbyGroups';
import { UNCATEGORISED } from './statusVocabulary';

const STANDBY_PAGE_SIZE = 200;

async function readJson(res: Response, fallback: string) {
  const json: { success?: boolean; error?: string; data?: unknown } = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || fallback);
  return json;
}

/** Inline regroup picker — moves the entry to another band immediately. */
function CategoryPicker({ row }: { row: StandbyRow }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (category: string) => {
      await readJson(await fetch('/api/standby-vehicles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, category }),
      }), 'Regroup failed');
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] }),
    onError: (err: Error) => toast.error(err.message),
  });
  const current = row.category?.trim() ?? '';
  const options: string[] = current && !(STANDBY_CATEGORIES as readonly string[]).includes(current) ? [current, ...STANDBY_CATEGORIES] : [...STANDBY_CATEGORIES];
  return (
    <div className="w-full min-w-[7rem] max-w-[11rem]">
      <Select
        aria-label={`Category for ${row.vehicleNo}`}
        selectSize="compact"
        value={current}
        placeholder={UNCATEGORISED}
        disabled={mutation.isPending}
        options={options.map((c) => ({ value: c, label: c }))}
        onChange={(e) => { if (e.target.value !== current) mutation.mutate(e.target.value); }}
      />
    </div>
  );
}

/** Model with the colour beneath — truncated, full text on hover. */
function ModelColour({ row }: { row: StandbyRow }) {
  return (
    <>
      <TruncCell text={displayText(row.makeModel)} className="max-w-[9rem] text-neutral-600 min-[1400px]:max-w-[14rem]" />
      {row.colour?.trim() && <TruncCell text={row.colour} className="max-w-[9rem] text-neutral-500 min-[1400px]:max-w-[14rem]" />}
    </>
  );
}

function Band({ name, count, open, onToggle }: { name: string; count: number; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="interactive dashboard-touch flex w-full items-center gap-3 group-band px-4 py-2 text-left">
      <CategoryBandLabel name={name} count={count} />
      <svg className={`ml-auto size-3 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

function tabLabel(row: StandbyRow): string {
  return row.currentTab ? STANDBY_TAB_LABEL[row.currentTab] ?? row.currentTab : '—';
}

interface GroupsProps {
  groups: Array<[string, StandbyRow[]]>;
  collapsed: ReadonlySet<string>;
  toggle: (name: string) => void;
}

function StandbyDesktop({ groups, collapsed, toggle }: GroupsProps) {
  const people = usePeopleDirectory();
  return (
    <div className="crm-list-table rt-scroll hidden md:block">
      <table className="w-full text-xs">
        <thead>
          <tr>
            <th className="label-th p-3 text-left">Vehicle</th>
            {/* Below 1400px model and colour stack under the plate; "added by" sits under the location. */}
            <th className="label-th hidden p-3 text-left min-[1400px]:table-cell">Model · colour</th>
            <th className="label-th p-3 text-left">Status</th>
            <th className="label-th p-3 text-left">Category</th>
            <th className="label-th p-3 text-left">Current tab</th>
            <th className="label-th hidden p-3 text-left lg:table-cell">Location · added by</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {groups.map(([name, groupRows]) => (
            <Fragment key={name}>
              <tr><td colSpan={6} className="p-0"><Band name={name} count={groupRows.length} open={!collapsed.has(name)} onToggle={() => toggle(name)} /></td></tr>
              {!collapsed.has(name) && groupRows.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-[var(--color-muted-bg)]">
                  <td className="px-3 py-2.5">
                    <PlateCell plate={r.vehicleNo} className="font-semibold" />
                    <span className="block min-[1400px]:hidden"><ModelColour row={r} /></span>
                  </td>
                  <td className="hidden px-3 py-2.5 min-[1400px]:table-cell"><ModelColour row={r} /></td>
                  <td className="whitespace-nowrap px-3 py-2.5"><VehicleStatusBadge status={r.status} /></td>
                  <td className="px-3 py-2.5"><CategoryPicker row={r} /></td>
                  <td className="px-3 py-2.5 text-neutral-600">{tabLabel(r)}</td>
                  <td className="hidden px-3 py-2.5 lg:table-cell">
                    <TruncCell text={r.location} className="max-w-[8rem] text-neutral-600 xl:max-w-[12rem]" />
                    {r.addedBy?.trim() && (
                      <TruncCell text={`Added by ${people.name(r.addedBy)}`} className="mt-0.5 max-w-[8rem] text-neutral-500 xl:max-w-[12rem]" />
                    )}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StandbyMobile({ groups, collapsed, toggle }: GroupsProps) {
  return (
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
                    {r.status?.trim() && <VehicleStatusBadge status={r.status} />}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-neutral-500">
                    {[displayText(r.makeModel), tabLabel(r)].filter((v) => v !== '—').join(' · ') || '—'}
                  </p>
                  <div className="mt-1.5"><CategoryPicker row={r} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function useStandbyList() {
  return useQuery<{ success: boolean; data: StandbyRow[] }>({
    queryKey: ['standby-vehicles'],
    queryFn: async () => (await readJson(await fetch('/api/standby-vehicles'), 'Failed to load the standby list')) as { success: boolean; data: StandbyRow[] },
  });
}

function useClearStandby(onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const json = await readJson(await fetch('/api/standby-vehicles', { method: 'DELETE' }), 'Clear failed');
      return json.data as { cleared: number };
    },
    onSuccess: (d) => {
      toast.success(`Standby list cleared (${fmtCount(d.cleared, 'vehicle')})`);
      void queryClient.invalidateQueries({ queryKey: ['standby-vehicles'] });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: onDone,
  });
}

/**
 * Standby — a shared view-only list of vehicles flagged with the "Standby…"
 * picker on the other tabs, grouped into the workbook's band categories.
 * Vehicles stay in their own register; "Clear list" empties the whole list so
 * a fresh selection can start. Uses the shared Replacements tab frame.
 */
export default function StandbyVehicleTab({ q = '', search }: { q?: string; search?: ReactNode }) {
  const { collapsed, toggle, collapseAll, expandAll } = useCollapsedGroups('standby');
  const query = useStandbyList();
  const [confirmClear, setConfirmClear] = useState(false);
  const clear = useClearStandby(() => setConfirmClear(false));

  const allRows = useMemo(() => query.data?.data ?? [], [query.data]);
  const rows = useMemo(() => matchesPlate(allRows, q), [allRows, q]);
  // Page over the band order so a page never splits a band out of sequence.
  const ordered = useMemo(() => groupStandby(rows).flatMap(([, list]) => list), [rows]);
  const paged = usePagedRows(ordered, q.trim(), STANDBY_PAGE_SIZE);
  const groups = useMemo(() => groupStandby(paged.rows), [paged.rows]);
  const filteredOut = allRows.length > 0 && rows.length === 0;
  const names = groups.map(([name]) => name);

  return (
    <ReplacementsTabFrame
      overlays={
        <ConfirmDialog
          open={confirmClear}
          onClose={() => setConfirmClear(false)}
          onConfirm={() => clear.mutate()}
          variant="danger"
          title="Clear the whole standby list?"
          description="Vehicles stay in their own tabs."
          confirmLabel="Clear list"
          loading={clear.isPending}
        />
      }
      search={search}
      summary={query.isPending ? 'Loading vehicles…' : `${fmtCount(rows.length, 'vehicle')} on standby · vehicles stay in their own tab`}
      actions={
        <Button variant="secondary" size="sm" disabled={clear.isPending || allRows.length === 0} onClick={() => setConfirmClear(true)}>
          {clear.isPending ? 'Clearing…' : 'Clear list'}
        </Button>
      }
      tableTools={<CollapseAllButton allCollapsed={names.length > 0 && names.every((n) => collapsed.has(n))} onCollapseAll={() => collapseAll(names)} onExpandAll={expandAll} />}
      query={query}
      isEmpty={rows.length === 0}
      empty={filteredOut
        ? { title: 'No standby vehicle matches', description: `Nothing on the standby list matches "${q.trim()}". Check the "Found in" strip above for other tabs.` }
        : { title: 'No standby vehicles selected', description: 'Use the "Standby…" picker on any vehicle in the other tabs to build today’s list — the category you pick becomes its band here.' }}
      pager={<TablePager page={paged.page} pageCount={paged.pageCount} pageSize={paged.pageSize} total={paged.total} noun="vehicle" onPage={paged.setPage} />}
    >
      <StandbyDesktop groups={groups} collapsed={collapsed} toggle={toggle} />
      <StandbyMobile groups={groups} collapsed={collapsed} toggle={toggle} />
    </ReplacementsTabFrame>
  );
}
