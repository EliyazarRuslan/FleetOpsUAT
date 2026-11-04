/**
 * Sheet rows for the Fleet tab exports (GET /api/fleet/export/[tab]) —
 * the same rows, order and display values the tab's table shows.
 */
import { cleanCce } from '@/components/fleet/cceDisplay';
import { filterRows, sortRows } from '@/components/fleet/tabs/genericFleetRows';
import type { ColumnDef } from '@/components/fleet/tabs/genericFleetTypes';
import { daysLeftNumber, fixKnownTypos } from '@/components/fleet/tabs/fleetDisplay';
import { servicingLabel } from '@/components/fleet/tabs/servicingStatus';
import { toISODate } from '@/lib/dateField';

type Row = Record<string, unknown>;
type NameOf = (code: string) => string;

const text = (v: unknown) => (v == null ? '' : String(v).trim());

function cellValue(col: ColumnDef, value: unknown, nameOf: NameOf): string {
  if (col.kind === 'cce') {
    const code = cleanCce(value);
    return code ? nameOf(code) : '';
  }
  if (value == null || text(value) === '') return '';
  if (col.format) return col.format(value);
  return col.kind === 'long' ? fixKnownTypos(value) : text(value);
}

/** A generic register (LTA, VEP, OBU, …): `q`, `sort`, `dir` as on screen. */
export function genericSheetRows(rows: Row[], columns: ColumnDef[], params: URLSearchParams, nameOf: NameOf): Row[] {
  const search = (col: ColumnDef, v: unknown) => cellValue(col, v, nameOf);
  const shown = sortRows(filterRows(rows, columns, params.get('q') ?? '', search), params.get('sort') ?? '', params.get('dir') === 'desc' ? 'desc' : 'asc');
  return shown.map((row) => Object.fromEntries(columns.map((col) => [col.label, cellValue(col, row[col.key], nameOf)])));
}

const person = (v: unknown, nameOf: NameOf) => {
  const code = cleanCce(v);
  return code ? nameOf(code) : '';
};
const days = (v: unknown) => daysLeftNumber(v) ?? '';
// yyyy-mm-dd when readable; anything else exports exactly as stored, never blank.
const date = (v: unknown) => toISODate(v) || text(v);

/** Fleet listing (CCE fleet listing / IDLE): the table columns plus the servicing and compliance dates. */
export function fleetSheetRows(vehicles: Row[], nameOf: NameOf): Row[] {
  return vehicles.map((v) => ({
    Vehicle: text(v.vehicleNumber),
    Type: text(v.vehicleType),
    Model: text(v.model),
    Customer: text(v.customerName),
    CCE: person(v.cceOwner, nameOf),
    'Backup CCE': person(v.backupCce, nameOf),
    Salesperson: text(v.salesman),
    Servicing: text(v.servicingOverdue) ? servicingLabel(text(v.servicingOverdue)) : '',
    'Servicing days left': days(v.servicingDaysToDue),
    'Last servicing': date(v.lastServicingDate),
    'Last servicing (km)': text(v.lastServicingMileage),
    'Next servicing': date(v.nextServicingDate),
    'LTA due': date(v.ltaDueDate),
    'LTA days left': days(v.ltaDaysToDue),
    'AVP due': date(v.avpDueDate),
    'AVP days left': days(v.avpDaysToDue),
    'Contract end': date(v.contractEndDate),
    Workshop: text(v.workshop),
    'Accident repair': fixKnownTypos(v.accidentRepair),
    'User remarks': text(v.userRemarks),
  }));
}

const MOVEMENT_LABEL: Record<string, string> = { RENTED_OUT: 'Rented out', RETURNED: 'Returned' };

export function movementSheetRows(rows: Row[]): Row[] {
  return rows.map((r) => ({
    Vehicle: text(r.vehicleNumber),
    Model: text(r.vehicleModel),
    Movement: MOVEMENT_LABEL[text(r.movement)] ?? text(r.movement),
    Active: r.active ? 'Yes' : '',
    Customer: text(r.customer),
    Date: date(r.date),
    By: text(r.actor),
  }));
}
