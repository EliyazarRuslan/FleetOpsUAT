/**
 * Capture checklist rows — one per existing photo category, in the flow's own
 * order, each with its one capture state. Pure; wording in `statusLanguage.ts`.
 */
import { resolveCaptureState, type CaptureState } from './statusLanguage';

export interface CaptureCategory {
  /** DOM id of the category's capture area (jump target). */
  anchorId: string;
  label: string;
  /** Required by the flow today — only then can it read "Required — missing". */
  required: boolean;
  /** Photos the server holds. */
  received: number;
  /** Picked on this phone, not sent yet. */
  onPhone: number;
}

export interface CaptureRow extends CaptureCategory {
  state: CaptureState;
}

export function captureRows(categories: readonly CaptureCategory[]): CaptureRow[] {
  return categories.map((c) => ({ ...c, state: resolveCaptureState(c) }));
}

/** The count worth showing beside a row's state (none for missing / not taken). */
export function captureRowCount(row: CaptureRow): number | undefined {
  if (row.state === 'all-received') return row.received;
  if (row.state === 'on-phone') return row.onPhone;
  return undefined;
}
