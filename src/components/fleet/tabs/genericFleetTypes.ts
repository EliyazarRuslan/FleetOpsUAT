import type { StatusTone } from '@/components/ui/StatusBadge';

export interface CreateFieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date';
  required?: boolean;
  placeholder?: string;
}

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
  emptyTitle?: string;
  emptyDescription?: string;
  /** When set, renders a "Create new" button + modal that POSTs to apiUrl. */
  createFields?: CreateFieldDef[];
  createTitle?: string;
}
