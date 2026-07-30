'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import {
  claimTypeTone,
  REGISTER_SECTIONS,
  type AccidentAction,
  type AccidentRegister,
} from '@/lib/accidentCases';
import { displayDate, displayText } from '@/components/vehicle-availability/helpers';
import AccidentRowDetail from './AccidentRowDetail';
import { EditCell, RepairStatusSelect } from './AccidentInlineEditors';
import type { AccidentRow, AccidentSave } from './types';

/** Days-in-workshop beyond this renders in danger tone. */
const DAYS_IN_WS_DANGER = 30;

interface Column {
  key: string;
  label: string;
  className?: string;
  sortField?: keyof AccidentRow;
  render: (r: AccidentRow) => ReactNode;
}

interface SortState { field: keyof AccidentRow; dir: 1 | -1 }

function compareRows(a: AccidentRow, b: AccidentRow, { field, dir }: SortState): number {
  const av = a[field];
  const bv = b[field];
  const aEmpty = av == null || String(av).trim() === '';
  const bEmpty = bv == null || String(bv).trim() === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

function daysInWsCell(r: AccidentRow): ReactNode {
  if (r.daysInWs == null) return <span className="text-neutral-300">—</span>;
  const danger = r.daysInWs > DAYS_IN_WS_DANGER;
  return (
    <span className={`font-mono tabular-nums ${danger ? 'font-semibold text-[var(--color-danger)]' : 'text-neutral-600'}`}>
      {r.daysInWs}d{r.dateReturn ? ' · back' : ''}
    </span>
  );
}

function estReadyCell(r: AccidentRow): ReactNode {
  if (!r.estReadyDate) return <span className="text-neutral-300">—</span>;
  const label = displayDate(String(r.estReadyDate).slice(0, 10));
  if (r.isOverdue) {
    return (
      <span className="font-semibold text-[var(--color-danger)]" title="Past the estimated ready date">
        {label} ⚠
      </span>
    );
  }
  return <span className="text-neutral-600">{label}</span>;
}

function buildColumns(register: AccidentRegister, onSave: AccidentSave | undefined, canEdit: (field: string) => boolean): Column[] {
  const claimCell = (r: AccidentRow): ReactNode =>
    r.claimType?.trim() ? (
      <StatusBadge tone={claimTypeTone(r.claimType)} size="sm">{r.claimType}</StatusBadge>
    ) : (
      <span className="text-neutral-300">—</span>
    );

  const textCell = (field: 'cce' | 'workshop' | 'cxInvoiceNo' | 'remarks') =>
    function AccidentTextCell(r: AccidentRow): ReactNode {
      if (onSave) return <EditCell row={r} field={field} value={r[field]} onSave={onSave} disabled={!canEdit(field)} />;
      return displayText(r[field]);
    };

  const base: Column[] = [
    { key: 'mxAccidentNo', label: 'MX No', sortField: 'mxAccidentNo', render: (r) => (
      <span className="font-mono tabular-nums text-neutral-600">{displayText(r.mxAccidentNo)}</span>
    ) },
    { key: 'claimType', label: 'Claim', sortField: 'claimType', render: claimCell },
    { key: 'cce', label: 'CCE', sortField: 'cce', render: textCell('cce') },
    { key: 'dateOfAccident', label: 'Accident Date', className: 'hidden lg:table-cell', sortField: 'dateOfAccident', render: (r) => displayText(r.dateOfAccident) },
    { key: 'description', label: 'Description', className: 'hidden xl:table-cell', render: (r) => displayText(r.description) },
    { key: 'workshop', label: 'Workshop', sortField: 'workshop', render: textCell('workshop') },
  ];

  if (register === 'BACKLOG') {
    return [
      ...base,
      { key: 'daysInWs', label: 'In WS', sortField: 'daysInWs', render: daysInWsCell },
      { key: 'estReady', label: 'Est Ready', sortField: 'estReadyDate', render: estReadyCell },
      {
        key: 'remarks',
        label: 'Repair Status',
        className: 'hidden lg:table-cell',
        sortField: 'remarks',
        render: (r) =>
          onSave ? <RepairStatusSelect row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} /> : displayText(r.remarks),
      },
    ];
  }
  return [
    ...base,
    { key: 'cxInvoiceNo', label: 'CX Invoice', sortField: 'cxInvoiceNo', render: textCell('cxInvoiceNo') },
    { key: 'mxStatus', label: 'MX Status', sortField: 'mxStatus', render: (r) => displayText(r.mxStatus) },
  ];
}

interface GroupedAccidentTableProps {
  rows: AccidentRow[];
  register: AccidentRegister;
  onSave?: AccidentSave;
  onAction?: (id: string, action: AccidentAction) => Promise<void>;
  /** Field-level edit grants — omit / always-true when not gating. */
  canEdit?: (field: string) => boolean;
  /** Action grants for the lifecycle buttons — omit / always-true when not gating. */
  canDo?: (action: string) => boolean;
}

const ALWAYS_EDITABLE = () => true;
const ALWAYS_PERMITTED = () => true;

export default function GroupedAccidentTable({ rows, register, onSave, onAction, canEdit = ALWAYS_EDITABLE, canDo = ALWAYS_PERMITTED }: GroupedAccidentTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [sort, setSort] = useState<SortState | null>(null);

  const handleSort = (field: keyof AccidentRow) => {
    setSort((prev) =>
      prev?.field === field
        ? prev.dir === 1 ? { field, dir: -1 } : null
        : { field, dir: 1 },
    );
  };

  const cols = useMemo(() => buildColumns(register, onSave, canEdit), [register, onSave, canEdit]);
  const colSpan = cols.length + 1;

  const sectionOrder = REGISTER_SECTIONS[register];
  const groups = useMemo(() => {
    const map = new Map<string, AccidentRow[]>();
    for (const r of rows) {
      const key = r.section?.trim() || 'Active Backlog';
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    if (sort) {
      for (const list of map.values()) list.sort((a, b) => compareRows(a, b, sort));
    }
    const rank = (key: string) => {
      const i = sectionOrder.findIndex((s) => s.key === key);
      return i === -1 ? sectionOrder.length : i;
    };
    return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  }, [rows, sort, sectionOrder]);

  const sectionLabel = (key: string) => sectionOrder.find((s) => s.key === key)?.label ?? key;

  const toggleSection = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleRow = (id: string) => setExpandedId((prev) => (prev === id ? null : id));

  const bandButton = (key: string, count: number, overdueCount: number) => {
    const open = !collapsed.has(key);
    return (
      <button
        type="button"
        onClick={() => toggleSection(key)}
        aria-expanded={open}
        className="interactive flex w-full items-center gap-3 bg-[var(--color-charcoal)] px-4 py-2.5 text-left"
      >
        <span className="text-[13px] font-bold uppercase tracking-[0.14em] text-[var(--color-primary)]">
          {sectionLabel(key)}
        </span>
        <span className="font-mono text-xs font-semibold tabular-nums text-neutral-200">{count}</span>
        {overdueCount > 0 && (
          <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-300">
            {overdueCount} overdue
          </span>
        )}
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
  };

  return (
    <div className="card overflow-hidden">
      {/* Desktop */}
      <div className="crm-list-table rt-scroll hidden md:block">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th
                className="label-th p-3 text-left"
                aria-sort={sort?.field === 'vehicleNo' ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
              >
                <button
                  type="button"
                  onClick={() => handleSort('vehicleNo')}
                  className={`group inline-flex items-center gap-1 uppercase transition-colors hover:text-charcoal ${sort?.field === 'vehicleNo' ? 'text-charcoal' : ''}`}
                  title="Sort by Vehicle"
                >
                  Vehicle
                  <span aria-hidden className={`text-[9px] leading-none transition-opacity ${sort?.field === 'vehicleNo' ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}>
                    {sort?.field === 'vehicleNo' && sort.dir === -1 ? '▼' : '▲'}
                  </span>
                </button>
              </th>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={`label-th p-3 text-left ${c.className ?? ''}`}
                  aria-sort={c.sortField && sort?.field === c.sortField ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  {c.sortField ? (
                    <button
                      type="button"
                      onClick={() => handleSort(c.sortField!)}
                      className={`group inline-flex items-center gap-1 uppercase transition-colors hover:text-charcoal ${sort?.field === c.sortField ? 'text-charcoal' : ''}`}
                      title={`Sort by ${c.label}`}
                    >
                      {c.label}
                      <span aria-hidden className={`text-[9px] leading-none transition-opacity ${sort?.field === c.sortField ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}>
                        {sort?.field === c.sortField && sort.dir === -1 ? '▼' : '▲'}
                      </span>
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {groups.map(([sectionKey, groupRows]) => (
              <Fragment key={sectionKey}>
                <tr>
                  <td colSpan={colSpan} className="p-0">
                    {bandButton(sectionKey, groupRows.length, groupRows.filter((r) => r.isOverdue).length)}
                  </td>
                </tr>
                {!collapsed.has(sectionKey) &&
                  groupRows.map((r) => {
                    const isExpanded = expandedId === r.id;
                    return (
                      <Fragment key={r.id}>
                        <tr
                          className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
                          onClick={() => toggleRow(r.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleRow(r.id);
                            }
                          }}
                          tabIndex={0}
                        >
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-1.5">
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
                              <span className="truncate font-bold text-charcoal">{r.vehicleNo}</span>
                            </span>
                            {r.vehicleModel?.trim() && r.vehicleModel.trim() !== r.vehicleNo && (
                              <span className="block truncate pl-[18px] text-[11px] text-neutral-400">{r.vehicleModel}</span>
                            )}
                          </td>
                          {cols.map((c) => {
                            const content = c.render(r);
                            return (
                              <td
                                key={c.key}
                                className={`max-w-[220px] truncate px-3 py-2.5 text-neutral-600 ${c.className ?? ''}`}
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
                              <AccidentRowDetail row={r} onSave={onSave} onAction={onAction} canEdit={canEdit} canDo={canDo} />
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
        {groups.map(([sectionKey, groupRows]) => (
          <div key={sectionKey}>
            {bandButton(sectionKey, groupRows.length, groupRows.filter((r) => r.isOverdue).length)}
            {!collapsed.has(sectionKey) && (
              <div className="divide-y divide-neutral-100">
                {groupRows.map((r) => {
                  const isExpanded = expandedId === r.id;
                  return (
                    <div key={r.id}>
                      <button
                        type="button"
                        onClick={() => toggleRow(r.id)}
                        aria-expanded={isExpanded}
                        className={`interactive block w-full px-4 py-3 text-left ${isExpanded ? 'bg-amber-50/40' : ''}`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-bold text-charcoal">{r.vehicleNo}</span>
                          {r.claimType?.trim() && (
                            <StatusBadge tone={claimTypeTone(r.claimType)} size="sm">{r.claimType}</StatusBadge>
                          )}
                          {r.isOverdue && (
                            <span className="text-[10px] font-bold uppercase text-[var(--color-danger)]">Overdue</span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-neutral-500">
                          {[r.mxAccidentNo ? `MX ${r.mxAccidentNo}` : null, r.workshop, r.cce]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </button>
                      {isExpanded && <AccidentRowDetail row={r} onSave={onSave} onAction={onAction} canEdit={canEdit} canDo={canDo} />}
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
