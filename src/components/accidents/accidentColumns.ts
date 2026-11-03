import { createElement, type ReactNode } from 'react';
import { RefCell, TruncCell, type ColumnVisibility } from '@/components/ui/table';
import type { AccidentRegister } from '@/lib/accidentCases';
import { ClaimCell, DaysInWsCell, EstReadyCell } from './AccidentCells';
import { EditCell, RepairStatusSelect } from './AccidentInlineEditors';
import type { AccidentRow, AccidentSave } from './types';

export interface AccidentColumn extends ColumnVisibility<AccidentRow> {
  label: string;
  className?: string;
  sortField?: keyof AccidentRow;
  render: (r: AccidentRow) => ReactNode;
}

type CanEdit = (field: string) => boolean;
type TextField = 'workshop' | 'cxInvoiceNo';
/** CCE code → person name. */
type PersonName = (value: string | null | undefined) => string;

// Width tiers, so the register fits its card from 1024px up (sidebar = 240px).
// Every column hidden at a width is in the case drawer (AccidentRowDetail
// lists every field), so nothing drops out of reach.
const XL_COL = 'hidden xl:table-cell';
const CCE_COL = 'hidden min-[1400px]:table-cell';
const WIDE_COL = 'hidden 2xl:table-cell';
const WIDEST_COL = 'hidden min-[1800px]:table-cell';
/** Long free text truncates inside the cell (title = full value). */
const TEXT_WIDTH = 'max-w-[7rem] xl:max-w-[9rem]';

/** Click-to-edit when the page can stage edits, a truncated read-only cell otherwise. */
function textRenderer(field: TextField, onSave: AccidentSave | undefined, canEdit: CanEdit) {
  return function renderTextCell(r: AccidentRow): ReactNode {
    return onSave
      ? createElement(EditCell, { row: r, field, value: r[field], onSave, disabled: !canEdit(field), className: `${TEXT_WIDTH} truncate align-bottom` })
      : createElement(TruncCell, { text: r[field], className: TEXT_WIDTH });
  };
}

function baseColumns(onSave: AccidentSave | undefined, canEdit: CanEdit, personName: PersonName): AccidentColumn[] {
  return [
    {
      key: 'mxAccidentNo', label: 'MX no', className: XL_COL, sortField: 'mxAccidentNo', hideWhenEmpty: true, value: (r) => r.mxAccidentNo,
      render: (r) => createElement(RefCell, { value: r.mxAccidentNo?.trim() || '—', className: 'text-neutral-600' }),
    },
    { key: 'claimType', label: 'Claim', sortField: 'claimType', hideWhenEmpty: true, value: (r) => r.claimType, render: (r) => createElement(ClaimCell, { row: r }) },
    {
      // The stored value is a CCE code; the table shows the person. Edit it in the case drawer (CCE lookup).
      key: 'cce', label: 'CCE', className: CCE_COL, sortField: 'cce', hideWhenEmpty: true, value: (r) => r.cce,
      render: (r) => createElement(TruncCell, { text: r.cce?.trim() ? personName(r.cce) : null, className: TEXT_WIDTH }),
    },
    {
      // Free text as captured ("13/07/2026 0930HRS") — shown verbatim, not parsed.
      key: 'dateOfAccident', label: 'Accident date', className: WIDE_COL, sortField: 'dateOfAccident',
      hideWhenEmpty: true, value: (r) => r.dateOfAccident,
      render: (r) => createElement(TruncCell, { text: r.dateOfAccident?.trim() || null, className: 'max-w-[8rem]' }),
    },
    {
      // Only from 1800px: below that the table would outgrow its card. The full
      // text stays one click away as "Accident description" in the case drawer.
      key: 'description', label: 'Description', className: WIDEST_COL, hideWhenEmpty: true, value: (r) => r.description,
      render: (r) => createElement(TruncCell, { text: r.description?.trim() || null, className: 'max-w-[14rem]' }),
    },
    { key: 'workshop', label: 'Workshop', sortField: 'workshop', hideWhenEmpty: true, value: (r) => r.workshop, render: textRenderer('workshop', onSave, canEdit) },
  ];
}

export function buildColumns(register: AccidentRegister, onSave: AccidentSave | undefined, canEdit: CanEdit, personName: PersonName = (v) => v ?? ''): AccidentColumn[] {
  const base = baseColumns(onSave, canEdit, personName);
  if (register === 'BACKLOG') {
    return [
      ...base,
      // Below xl the est. ready date stacks under the days in workshop.
      { key: 'daysInWs', label: 'Days in WS', sortField: 'daysInWs', hideWhenEmpty: true, value: (r) => r.daysInWs, render: (r) => createElement(DaysInWsCell, { row: r, withEstReady: true }) },
      { key: 'estReady', label: 'Est. ready', className: XL_COL, sortField: 'estReadyDate', hideWhenEmpty: true, value: (r) => r.estReadyDate, render: (r) => createElement(EstReadyCell, { row: r }) },
      {
        // Always shown: the select is how a case gets marked repaired.
        key: 'remarks', label: 'Repair status', className: 'hidden lg:table-cell', sortField: 'remarks',
        render: (r) =>
          onSave
            ? createElement(RepairStatusSelect, { row: r, value: r.remarks, onSave, disabled: !canEdit('remarks') })
            : createElement(TruncCell, { text: r.remarks?.trim() || null }),
      },
    ];
  }
  return [
    ...base,
    { key: 'cxInvoiceNo', label: 'CX invoice', className: XL_COL, sortField: 'cxInvoiceNo', hideWhenEmpty: true, value: (r) => r.cxInvoiceNo, render: textRenderer('cxInvoiceNo', onSave, canEdit) },
    {
      key: 'mxStatus', label: 'MX status', sortField: 'mxStatus', hideWhenEmpty: true, value: (r) => r.mxStatus,
      render: (r) => createElement(TruncCell, { text: r.mxStatus?.trim() || null, className: 'max-w-[8rem] xl:max-w-[10rem]' }),
    },
  ];
}
