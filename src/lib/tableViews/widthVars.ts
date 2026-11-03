import { ABS_MAX_WIDTH, ABS_MIN_WIDTH, MAX_COLUMNS } from './schema';

/**
 * The only values ever written as column-width CSS: validated integer pixel
 * lengths on `--fc-cw-<index>` / `--fc-rt-w`. Used both for the nonced class
 * (useCspStyle) and the CSSOM drag preview, so neither path can carry
 * arbitrary text into a stylesheet or a style declaration.
 */

export const TABLE_WIDTH_VAR = '--fc-rt-w';
const MAX_TABLE_WIDTH = MAX_COLUMNS * ABS_MAX_WIDTH;

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function columnWidthVar(index: unknown): string {
  if (!isIntegerIn(index, 0, MAX_COLUMNS - 1)) throw new Error('Invalid column index');
  return `--fc-cw-${index}`;
}

export function columnPx(width: unknown): string {
  if (!isIntegerIn(width, ABS_MIN_WIDTH, ABS_MAX_WIDTH)) throw new Error('Invalid column width');
  return `${width}px`;
}

export function tablePx(width: unknown): string {
  if (!isIntegerIn(width, 0, MAX_TABLE_WIDTH)) throw new Error('Invalid table width');
  return `${width}px`;
}

export interface WidthColumn {
  index: number;
  width: number;
}

/** Custom properties for one table: every visible column plus the table total. */
export function columnWidthStyle(columns: readonly WidthColumn[]): Record<string, string> {
  const style: Record<string, string> = {};
  let total = 0;
  for (const col of columns) {
    style[columnWidthVar(col.index)] = columnPx(col.width);
    total += col.width;
  }
  style[TABLE_WIDTH_VAR] = tablePx(total);
  return style;
}

/**
 * Live drag preview through the CSSOM (not governed by `style-src-attr`).
 * Rejects anything that is not a validated index / integer px; returns false
 * and writes nothing in that case.
 */
export function writeWidthPreview(table: HTMLElement | null, index: unknown, width: unknown, tableWidth: unknown): boolean {
  if (!table) return false;
  let name: string;
  let px: string;
  let total: string;
  try {
    name = columnWidthVar(index);
    px = columnPx(width);
    total = tablePx(tableWidth);
  } catch {
    return false;
  }
  table.style.setProperty(name, px);
  table.style.setProperty(TABLE_WIDTH_VAR, total);
  return true;
}

/** Drop preview properties so the nonced class is authoritative again. */
export function clearWidthPreview(table: HTMLElement | null, index: unknown): void {
  if (!table) return;
  try {
    table.style.removeProperty(columnWidthVar(index));
  } catch {
    // invalid index: nothing was written for it
  }
  table.style.removeProperty(TABLE_WIDTH_VAR);
  // An emptied declaration block still leaves `style=""`; remove the attribute.
  if (table.style.length === 0) table.removeAttribute('style');
}
