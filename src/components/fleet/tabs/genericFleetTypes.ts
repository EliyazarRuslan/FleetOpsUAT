import type { StatusTone } from '@/components/ui/StatusBadge';
import type { CreateFieldDef } from '../createFields';

export type { CreateFieldDef } from '../createFields';

/**
 * How a cell displays its value:
 * - plate: vehicle number, one line, never truncated
 * - long:  free text (customer, model, remarks), one line + tooltip
 * - cce:   owner name; spreadsheet placeholders ("#N/A") show a muted "Unassigned"
 */
export type ColumnKind = 'plate' | 'long' | 'cce';

export interface ColumnDef {
  key: string;
  label: string;
  kind?: ColumnKind;
  editable?: boolean;
  type?: 'text' | 'number' | 'select' | 'date';
  options?: string[];
  format?: (val: unknown) => string;
  badge?: (val: unknown) => { text: string; tone: StatusTone } | null;
  /**
   * Below this breakpoint the column hides and its value (still editable)
   * stacks under the row's first cell, so the register fits its card at a
   * 1024px viewport. Omit for columns that always show.
   */
  stack?: 'xl' | '2xl';
}

export interface GenericFleetTabConfig {
  apiUrl: string;
  queryKey: string;
  /** Permission module for field-level edit grants (RBAC deny-by-default). */
  module: string;
  columns: ColumnDef[];
  /** Row noun for counts / pager / export: ["OBU record", "OBU records"]. */
  noun: readonly [singular: string, plural: string];
  /** Empty tab: say why — where this register's data comes from. */
  emptyTitle: string;
  emptyDescription: string;
  /** Where the data is entered, when that is another page. */
  emptyLink?: { href: string; label: string };
  /** When set, renders a "Create new" button + modal that POSTs to apiUrl. */
  createFields?: CreateFieldDef[];
  createTitle?: string;
}
