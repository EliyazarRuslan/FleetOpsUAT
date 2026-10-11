'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell } from '@/components/ui/table';
import AvailabilityRowDetail from './AvailabilityRowDetail';
import { daysOutClass, displayDate, displayText } from './helpers';
import { EditCell, EditDate, RemarksArea, StatusSelect } from './InlineEditors';
import { StandbyVehButton } from './MoveAndStandby';
import CollapseAllButton from './CollapseAllButton';
import CategoryBandControls from './CategoryBandControls';
import CreateCategoryButton from './CreateCategoryButton';
import SortHeaderButton from './SortHeaderButton';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { usePoolCategoryOrder } from '@/hooks/usePoolCategoryOrder';
import { SOURCE_TAB_DB, type AvailabilityTabKey } from '@/lib/availabilityStatus';
import type { AvailabilityRow, AvailabilitySave } from './types';

type Variant = 'available' | 'loust' | 'close-rental';

interface Column {
  key: string;
  label: string;
  /** Responsive-hide class applied to both th and td. */
  className?: string;
  /** Row field to sort on when the header is clicked. Omit = not sortable. */
  sortField?: keyof AvailabilityRow;
  render: (r: AvailabilityRow) => ReactNode;
}

interface SortState { field: keyof AvailabilityRow; dir: 1 | -1 }

/** Nulls/empties sort last regardless of direction; numeric-aware compare. */
function compareRows(a: AvailabilityRow, b: AvailabilityRow, { field, dir }: SortState): number {
  const av = a[field];
  const bv = b[field];
  const aEmpty = av == null || String(av).trim() === '';
  const bEmpty = bv == null || String(bv).trim() === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

const UNCATEGORISED = 'Uncategorised';

const CATEGORY_ORDER: Record<Variant, string[]> = {
  available: [
    'Available',
    'Pending',
    'Completed',
    'New Rental Reservation',
    'Confirmed to Dispose',
    'JTI',
    'Safe Keeping',
    'Staff',
    'Limo',
  ],
  loust: ['AIG Standby', '1-Hour Standby', 'C&C Standby', 'ShortTerm Pool'],
  'close-rental': ['Pending Close Rental'],
};

// Width tiers, so each register fits its card from a 1024px viewport up
// (sidebar = 240px). Every column hidden at a width stays reachable in the
// expanded row (AvailabilityRowDetail lists every field, Model under the plate).
/** Model gets its own column from 1400px; below that it stacks under the plate. */
const MODEL_COL = 'hidden min-[1400px]:table-cell';
const XL_COL = 'hidden xl:table-cell';
const WIDE_COL = 'hidden 2xl:table-cell';

function daysOutCell(r: AvailabilityRow): ReactNode {
  if (!r.daysOut?.trim()) return '—';
  return <span className={daysOutClass(r.daysOut)}>{r.daysOut}</span>;
}

function buildColumns(variant: Variant, onSave: AvailabilitySave | undefined, canEdit: (field: string) => boolean): Column[] {
  const statusCell = (r: AvailabilityRow): ReactNode => {
    if (onSave) return <StatusSelect row={r} value={r.status} onSave={onSave} disabled={!canEdit('status')} />;
    if (!r.status?.trim()) return '—';
    return <StatusBadge status={r.status} size="sm" />;
  };

  const textCell = (field: 'customer' | 'daysOut' | 'dateReadyToReturn' | 'location' | 'vepInstall' | 'mileage', extra = '') =>
    function TextEditableCell(r: AvailabilityRow): ReactNode {
      if (onSave) return <EditCell row={r} field={field} value={r[field]} onSave={onSave} className={extra} disabled={!canEdit(field)} />;
      return field === 'daysOut' ? daysOutCell(r) : displayText(r[field]);
    };

  const dateCell = (field: 'dateOut' | 'ordDate' | 'contractEndDate') =>
    function DateEditableCell(r: AvailabilityRow): ReactNode {
      if (onSave) return <EditDate row={r} field={field} value={r[field]} display={displayDate(r[field])} onSave={onSave} disabled={!canEdit(field)} />;
      return displayDate(r[field]);
    };

  const daysOutEditable = (r: AvailabilityRow): ReactNode =>
    onSave ? <EditCell row={r} field="daysOut" value={r.daysOut} onSave={onSave} className={daysOutClass(r.daysOut)} disabled={!canEdit('daysOut')} /> : daysOutCell(r);

  if (variant === 'available') {
    return [
      { key: 'makeModel', label: 'Model', className: `w-44 ${MODEL_COL}`, sortField: 'makeModel', render: (r) => displayText(r.makeModel) },
      { key: 'parking', label: 'Parking', className: `w-20 ${XL_COL}`, sortField: 'parking', render: (r) => displayText(r.parking) },
      { key: 'status', label: 'Status', className: 'min-w-[8.5rem]', sortField: 'status', render: statusCell },
      { key: 'age', label: 'Age', className: `w-12 ${XL_COL}`, sortField: 'ageYears', render: (r) => displayText(r.ageYears) },
      { key: 'mileage', label: 'Mileage', className: `w-16 ${XL_COL}`, sortField: 'mileage', render: textCell('mileage') },
      {
        key: 'remarks',
        label: 'Remarks',
        className: WIDE_COL,
        render: (r) => (onSave ? <RemarksArea row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} /> : displayText(r.remarks)),
      },
      { key: 'dateOut', label: 'Date out', className: 'w-24', sortField: 'dateOut', render: dateCell('dateOut') },
      { key: 'daysOut', label: 'Days out', className: 'w-16', sortField: 'daysOut', render: daysOutEditable },
      // "Ready to Return" lives in the row detail — dropping it from the list
      // keeps the Standby column on-screen without horizontal scrolling.
      { key: 'location', label: 'Location', className: `w-24 ${WIDE_COL}`, sortField: 'location', render: textCell('location') },
      ...(onSave
        ? [{
            key: 'standby',
            label: 'Standby',
            className: 'w-24',
            render: (r: AvailabilityRow) => <StandbyVehButton vehicleNo={r.vehicleNo} source={r.sourceTab} />,
          }]
        : []),
    ];
  }
  if (variant === 'close-rental') {
    return [
      { key: 'makeModel', label: 'Model', className: MODEL_COL, sortField: 'makeModel', render: (r) => displayText(r.makeModel) },
      { key: 'status', label: 'Status', sortField: 'status', render: statusCell },
      { key: 'age', label: 'Age', className: WIDE_COL, sortField: 'ageYears', render: (r) => displayText(r.ageYears) },
      { key: 'mileage', label: 'Mileage', className: XL_COL, sortField: 'mileage', render: textCell('mileage') },
      { key: 'sales', label: 'Sales', className: XL_COL, sortField: 'sales', render: (r) => displayText(r.sales) },
      { key: 'dateOut', label: 'Date out', sortField: 'dateOut', render: dateCell('dateOut') },
      { key: 'ready', label: 'Date to return', sortField: 'dateReadyToReturn', render: textCell('dateReadyToReturn') },
      {
        key: 'remarks',
        label: 'Remarks',
        className: WIDE_COL,
        render: (r) => (onSave ? <RemarksArea row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} /> : displayText(r.remarks)),
      },
      ...(onSave
        ? [{
            key: 'standby',
            label: 'Standby',
            className: 'w-24',
            render: (r: AvailabilityRow) => <StandbyVehButton vehicleNo={r.vehicleNo} source={r.sourceTab} />,
          }]
        : []),
    ];
  }
  return [
    { key: 'makeModel', label: 'Model', className: MODEL_COL, sortField: 'makeModel', render: (r) => displayText(r.makeModel) },
    { key: 'parking', label: 'Parking', className: `w-20 ${WIDE_COL}`, sortField: 'parking', render: (r) => displayText(r.parking) },
    { key: 'status', label: 'Status', sortField: 'status', render: statusCell },
    { key: 'ordDate', label: 'ORD', className: WIDE_COL, sortField: 'ordDate', render: dateCell('ordDate') },
    { key: 'vep', label: 'VEP', className: WIDE_COL, sortField: 'vepInstall', render: textCell('vepInstall') },
    { key: 'contractEnd', label: 'Contract end', sortField: 'contractEndDate', render: dateCell('contractEndDate') },
    { key: 'dateOut', label: 'Date out', sortField: 'dateOut', render: dateCell('dateOut') },
    { key: 'daysOut', label: 'Days out', className: XL_COL, sortField: 'daysOut', render: daysOutEditable },
    { key: 'ready', label: 'Ready to return', className: XL_COL, sortField: 'dateReadyToReturn', render: textCell('dateReadyToReturn') },
    {
      key: 'remarks',
      label: 'Remarks',
      className: WIDE_COL,
      render: (r) => (onSave ? <RemarksArea row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} /> : displayText(r.remarks)),
    },
    ...(onSave
      ? [{
          key: 'standby',
          label: 'Standby',
          className: 'w-24',
          render: (r: AvailabilityRow) => <StandbyVehButton vehicleNo={r.vehicleNo} source={r.sourceTab} />,
        }]
      : []),
  ];
}

/**
 * Per-column cell classes. Remarks wrap with room to breathe; status, dates
 * and the standby picker never truncate; everything else is one line.
 */
const NOWRAP_CELL = 'whitespace-nowrap px-3 py-2.5 text-neutral-600';
const CELL_CLASS: Record<string, string> = {
  remarks: 'min-w-[220px] max-w-[380px] whitespace-normal px-3 py-2.5 text-neutral-600',
  standby: NOWRAP_CELL,
  status: NOWRAP_CELL,
  dateOut: NOWRAP_CELL,
  ordDate: NOWRAP_CELL,
  contractEnd: NOWRAP_CELL,
  daysOut: NOWRAP_CELL,
};
const DEFAULT_CELL_CLASS = 'max-w-[200px] truncate px-3 py-2.5 text-neutral-600';

/** Stable default so the buildColumns memo doesn't recompute when no gating is supplied. */
const ALWAYS_EDITABLE = (): boolean => true;

interface GroupedAvailabilityTableProps {
  rows: AvailabilityRow[];
  variant: Variant;
  /** When provided, status/category/remarks become inline-editable (staged). */
  onSave?: AvailabilitySave;
  /** Field-level edit grant check; when a field returns false its editor is greyed + disabled. */
  canEdit?: (field: string) => boolean;
}

export default function GroupedAvailabilityTable({ rows, variant, onSave, canEdit = ALWAYS_EDITABLE }: GroupedAvailabilityTableProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Per-user persisted collapse state + category order (each login keeps its own layout).
  const { collapsed, toggle: toggleCategory, collapseAll, expandAll } = useCollapsedGroups(variant);
  const scope = SOURCE_TAB_DB[variant as AvailabilityTabKey] ?? variant;
  const { data: managedCategories } = usePoolCategories(scope);
  const { applyOrder: applyCategoryOrder, move: moveCategory } = usePoolCategoryOrder(scope);
  const managedNames = useMemo(
    () => new Set((managedCategories ?? []).flatMap((c) => (c.managed ? [c.name] : []))),
    [managedCategories],
  );
  // Default: Model A→Z within each category. Header clicks cycle
  // asc → desc → off (off = source order) on any sortable column.
  const [sort, setSort] = useState<SortState | null>({ field: 'makeModel', dir: 1 });
  const handleSort = (field: keyof AvailabilityRow) => {
    setSort((prev) =>
      prev?.field === field
        ? prev.dir === 1 ? { field, dir: -1 } : null
        : { field, dir: 1 },
    );
  };

  const cols = useMemo(() => buildColumns(variant, onSave, canEdit), [variant, onSave, canEdit]);
  // +1: leading Vehicle column (OBU lives in the row detail).
  const colSpan = cols.length + 1;
  // Both variants expand — the detail row hosts the category/remarks editors.
  const expandable = true;

  // Category options for reassignment: managed categories + known order + observed.
  const categoryOptions = useMemo(() => {
    const seen = new Set<string>((managedCategories ?? []).map((c) => c.name));
    for (const n of CATEGORY_ORDER[variant]) seen.add(n);
    for (const r of rows) {
      const c = r.category?.trim();
      if (c) seen.add(c);
    }
    return [...seen];
  }, [rows, variant, managedCategories]);

  const groups = useMemo(() => {
    const map = new Map<string, AvailabilityRow[]>();
    // Seed managed categories so empty ones still render as drop targets.
    for (const c of managedCategories ?? []) map.set(c.name, []);
    for (const r of rows) {
      const key = r.category?.trim() || UNCATEGORISED;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    if (sort) {
      for (const list of map.values()) list.sort((a, b) => compareRows(a, b, sort));
    }
    // Order by the user's saved order; Uncategorised always last.
    const names = [...map.keys()].filter((n) => n !== UNCATEGORISED);
    const ordered = applyCategoryOrder(names);
    if (map.has(UNCATEGORISED)) ordered.push(UNCATEGORISED);
    return ordered.map((name) => [name, map.get(name) ?? []] as [string, AvailabilityRow[]]);
  }, [rows, sort, managedCategories, applyCategoryOrder]);

  const toggleRow = (id: number) => setExpandedId((prev) => (prev === id ? null : id));

  const orderedNames = groups.flatMap(([n]) => (n !== UNCATEGORISED ? [n] : []));

  const bandButton = (name: string, count: number) => {
    const open = !collapsed.has(name);
    return (
      <div className="flex w-full items-center gap-3 group-band px-4 py-2">
        <button
          type="button"
          onClick={() => toggleCategory(name)}
          aria-expanded={open}
          className="interactive flex flex-1 items-center gap-3 text-left"
        >
          <span className="group-band-label">{name}</span>
          <span className="group-band-count">{count}</span>
          <svg
            className={`size-3 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
        {onSave && name !== UNCATEGORISED && (
          <CategoryBandControls
            name={name}
            count={count}
            managed={managedNames.has(name)}
            scope={scope}
            onMoveUp={() => moveCategory(orderedNames, name, -1)}
            onMoveDown={() => moveCategory(orderedNames, name, 1)}
          />
        )}
      </div>
    );
  };

  const groupNames = groups.map(([name]) => name);
  const allCollapsed = groupNames.length > 0 && groupNames.every((n) => collapsed.has(n));

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-end gap-2 border-b border-neutral-100 px-3 py-2">
        {onSave && <CreateCategoryButton scope={scope} />}
        <CollapseAllButton
          allCollapsed={allCollapsed}
          onCollapseAll={() => collapseAll(groupNames)}
          onExpandAll={expandAll}
        />
      </div>
      {/* Desktop */}
      <div className="crm-list-table rt-scroll hidden md:block">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th
                className="label-th w-32 p-3 text-left"
                aria-sort={sort?.field === 'vehicleNo' ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
              >
                <SortHeaderButton
                  label="Vehicle"
                  active={sort?.field === 'vehicleNo'}
                  descending={sort?.field === 'vehicleNo' && sort.dir === -1}
                  onClick={() => handleSort('vehicleNo')}
                />
              </th>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={`label-th p-3 text-left ${c.className ?? ''}`}
                  aria-sort={c.sortField && sort?.field === c.sortField ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  {c.sortField ? (
                    <SortHeaderButton
                      label={c.label}
                      active={sort?.field === c.sortField}
                      descending={sort?.field === c.sortField && sort.dir === -1}
                      onClick={() => handleSort(c.sortField!)}
                    />
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {groups.map(([name, groupRows]) => (
              <Fragment key={name}>
                <tr>
                  <td colSpan={colSpan} className="p-0">
                    {bandButton(name, groupRows.length)}
                  </td>
                </tr>
                {!collapsed.has(name) &&
                  groupRows.map((r) => {
                    const isExpanded = expandable && expandedId === r.id;
                    return (
                      <Fragment key={r.id}>
                        <tr
                          className={
                            expandable
                              ? `cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`
                              : 'transition-colors hover:bg-[var(--color-muted-bg)]'
                          }
                          onClick={expandable ? () => toggleRow(r.id) : undefined}
                          onKeyDown={
                            expandable
                              ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    toggleRow(r.id);
                                  }
                                }
                              : undefined
                          }
                          tabIndex={expandable ? 0 : undefined}
                        >
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-1.5">
                              {expandable && (
                                <svg
                                  className={`size-3 shrink-0 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                  aria-hidden
                                >
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                </svg>
                              )}
                              <PlateCell plate={r.vehicleNo} className="font-semibold" />
                            </span>
                            {/* Below 1400px the Model column is hidden; the model stacks here. */}
                            {r.makeModel?.trim() && (
                              <span
                                className={`block max-w-[9rem] truncate text-xs text-neutral-500 min-[1400px]:hidden ${expandable ? 'pl-[18px]' : ''}`}
                                title={[r.makeModel, r.colour].filter(Boolean).join(' · ')}
                              >
                                {r.makeModel}
                              </span>
                            )}
                            {r.colour?.trim() && (
                              <span className={`block truncate text-xs text-neutral-400 ${expandable ? 'pl-[18px]' : ''}`}>
                                {r.colour}
                              </span>
                            )}
                          </td>
                          {cols.map((c) => {
                            const content = c.render(r);
                            const cellCls = CELL_CLASS[c.key] ?? DEFAULT_CELL_CLASS;
                            return (
                              <td
                                key={c.key}
                                className={`${cellCls} ${c.className ?? ''}`}
                                title={typeof content === 'string' ? content : undefined}
                              >
                                {content}
                              </td>
                            );
                          })}
                        </tr>
                        {isExpanded && (
                          <tr>
                            <td colSpan={colSpan} className="p-0" onClick={(e) => e.stopPropagation()}>
                              <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="md:hidden">
        {groups.map(([name, groupRows]) => (
          <div key={name}>
            {bandButton(name, groupRows.length)}
            {!collapsed.has(name) && (
              <div className="divide-y divide-neutral-100">
                {groupRows.map((r) => {
                  const isExpanded = expandedId === r.id;
                  return (
                    <div key={r.id}>
                      <button
                        type="button"
                        onClick={() => toggleRow(r.id)}
                        aria-expanded={isExpanded}
                        className={`interactive block w-full px-4 py-3 text-left ${isExpanded ? 'bg-[var(--color-primary-50)]' : ''}`}
                      >
                        <span className="flex items-center gap-2">
                          <PlateCell plate={r.vehicleNo} className="font-semibold" />
                          {r.status?.trim() && <StatusBadge status={r.status} size="sm" />}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-neutral-500">
                          {[displayText(r.makeModel), r.customer?.trim() || (r.daysOut?.trim() ? `${r.daysOut} days out` : null)]
                            .filter((v) => v && v !== '—')
                            .join(' · ') || '—'}
                        </span>
                      </button>
                      {isExpanded && <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
