'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { availabilityStatusTone } from '@/lib/availabilityStatus';
import AvailabilityRowDetail from './AvailabilityRowDetail';
import { daysOutClass, displayDate, displayText } from './helpers';
import { EditCell, EditDate, RemarksArea, StatusSelect } from './InlineEditors';
import type { AvailabilityRow, AvailabilitySave } from './types';

type Variant = 'available' | 'loust';

interface Column {
  key: string;
  label: string;
  /** Responsive-hide class applied to both th and td. */
  className?: string;
  render: (r: AvailabilityRow) => ReactNode;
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
};

function daysOutCell(r: AvailabilityRow): ReactNode {
  if (!r.daysOut?.trim()) return '—';
  return <span className={daysOutClass(r.daysOut)}>{r.daysOut}</span>;
}

function buildColumns(variant: Variant, onSave: AvailabilitySave | undefined): Column[] {
  const statusCell = (r: AvailabilityRow): ReactNode => {
    if (onSave) return <StatusSelect row={r} value={r.status} onSave={onSave} />;
    if (!r.status?.trim()) return '—';
    return (
      <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
        {r.status}
      </StatusBadge>
    );
  };

  const textCell = (field: 'customer' | 'daysOut' | 'dateReadyToReturn' | 'location' | 'vepInstall', extra = '') =>
    function TextEditableCell(r: AvailabilityRow): ReactNode {
      if (onSave) return <EditCell row={r} field={field} value={r[field]} onSave={onSave} className={extra} />;
      return field === 'daysOut' ? daysOutCell(r) : displayText(r[field]);
    };

  const dateCell = (field: 'dateOut' | 'ordDate' | 'contractEndDate') =>
    function DateEditableCell(r: AvailabilityRow): ReactNode {
      if (onSave) return <EditDate row={r} field={field} value={r[field]} display={displayDate(r[field])} onSave={onSave} />;
      return displayDate(r[field]);
    };

  const daysOutEditable = (r: AvailabilityRow): ReactNode =>
    onSave ? <EditCell row={r} field="daysOut" value={r.daysOut} onSave={onSave} className={daysOutClass(r.daysOut)} /> : daysOutCell(r);

  if (variant === 'available') {
    return [
      { key: 'makeModel', label: 'Model', render: (r) => displayText(r.makeModel) },
      { key: 'colour', label: 'Colour', className: 'hidden xl:table-cell', render: (r) => displayText(r.colour) },
      { key: 'status', label: 'Status', render: statusCell },
      { key: 'customer', label: 'Customer', render: textCell('customer') },
      { key: 'dateOut', label: 'Date Out', render: dateCell('dateOut') },
      { key: 'daysOut', label: 'Days Out', render: daysOutEditable },
      { key: 'ready', label: 'Ready to Return', render: textCell('dateReadyToReturn') },
      { key: 'location', label: 'Location', className: 'hidden lg:table-cell', render: textCell('location') },
    ];
  }
  return [
    { key: 'makeModel', label: 'Model', render: (r) => displayText(r.makeModel) },
    { key: 'colour', label: 'Colour', className: 'hidden xl:table-cell', render: (r) => displayText(r.colour) },
    { key: 'status', label: 'Status', render: statusCell },
    { key: 'ordDate', label: 'ORD', className: 'hidden xl:table-cell', render: dateCell('ordDate') },
    { key: 'vep', label: 'VEP', className: 'hidden xl:table-cell', render: textCell('vepInstall') },
    { key: 'contractEnd', label: 'Contract End', render: dateCell('contractEndDate') },
    { key: 'dateOut', label: 'Date Out', render: dateCell('dateOut') },
    { key: 'daysOut', label: 'Days Out', render: daysOutEditable },
    { key: 'ready', label: 'Ready to Return', render: textCell('dateReadyToReturn') },
    {
      key: 'remarks',
      label: 'Remarks',
      render: (r) => (onSave ? <RemarksArea row={r} value={r.remarks} onSave={onSave} /> : displayText(r.remarks)),
    },
  ];
}

interface GroupedAvailabilityTableProps {
  rows: AvailabilityRow[];
  variant: Variant;
  /** When provided, status/category/remarks become inline-editable (staged). */
  onSave?: AvailabilitySave;
}

export default function GroupedAvailabilityTable({ rows, variant, onSave }: GroupedAvailabilityTableProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const cols = useMemo(() => buildColumns(variant, onSave), [variant, onSave]);
  // +2: leading OBU column + Vehicle column (mirrors the Replacement Pool layout).
  const colSpan = cols.length + 2;
  // Both variants expand — the detail row hosts the category/remarks editors.
  const expandable = true;

  // Category options for reassignment: known section order + anything observed.
  const categoryOptions = useMemo(() => {
    const seen = new Set<string>(CATEGORY_ORDER[variant]);
    for (const r of rows) {
      const c = r.category?.trim();
      if (c) seen.add(c);
    }
    return [...seen];
  }, [rows, variant]);

  const groups = useMemo(() => {
    const map = new Map<string, AvailabilityRow[]>();
    for (const r of rows) {
      const key = r.category?.trim() || UNCATEGORISED;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    const order = CATEGORY_ORDER[variant];
    const rank = (name: string) => {
      const i = order.indexOf(name);
      return i === -1 ? order.length : i;
    };
    return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  }, [rows, variant]);

  const toggleCategory = (name: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const toggleRow = (id: number) => setExpandedId((prev) => (prev === id ? null : id));

  const bandButton = (name: string, count: number) => {
    const open = !collapsed.has(name);
    return (
      <button
        type="button"
        onClick={() => toggleCategory(name)}
        aria-expanded={open}
        className="interactive flex w-full items-center gap-3 bg-[var(--color-charcoal)] px-4 py-2.5 text-left"
      >
        <span className="label-eyebrow text-[var(--color-primary)]">{name}</span>
        <span className="font-mono text-[11px] tabular-nums text-neutral-400">{count}</span>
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
              <th className="label-th w-20 p-3 text-left">OBU</th>
              <th className="label-th p-3 text-left">Vehicle</th>
              {cols.map((c) => (
                <th key={c.key} className={`label-th p-3 text-left ${c.className ?? ''}`}>
                  {c.label}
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
                              ? `cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`
                              : 'transition-colors hover:bg-amber-50/30'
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
                          <td className="truncate px-3 py-2.5 text-neutral-500" title={r.obuUnit ?? undefined}>
                            {r.obuUnit?.trim() || '—'}
                          </td>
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
                              <span className="truncate font-bold text-charcoal">{r.vehicleNo}</span>
                            </span>
                          </td>
                          {cols.map((c) => {
                            const content = c.render(r);
                            return (
                              <td
                                key={c.key}
                                className={`max-w-[200px] truncate px-3 py-2.5 text-neutral-600 ${c.className ?? ''}`}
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
                              <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} />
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
                        className={`interactive block w-full px-4 py-3 text-left ${isExpanded ? 'bg-amber-50/40' : ''}`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-bold text-charcoal">{r.vehicleNo}</span>
                          {r.status?.trim() && (
                            <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
                              {r.status}
                            </StatusBadge>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-neutral-500">
                          {[displayText(r.makeModel), r.customer?.trim() || (r.daysOut?.trim() ? `${r.daysOut} days out` : null)]
                            .filter((v) => v && v !== '—')
                            .join(' · ') || '—'}
                        </span>
                      </button>
                      {isExpanded && <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} />}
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
