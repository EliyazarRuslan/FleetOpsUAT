import { fmtNumber } from '@/lib/format/number';
import { displayPerson } from '@/lib/format/person';
import type { CompletedRecovery } from './types';

/** The SRT/CCR credited with the job: whoever completed it, else who attended. */
export function recoveryCrew(row: Pick<CompletedRecovery, 'completed_by' | 'attended_by'>): string {
  return displayPerson(row.completed_by, row.attended_by);
}

/** "SGX1234A (Toyota Hiace)" — null when no replacement was issued. */
export function replacementLabel(row: Pick<CompletedRecovery, 'replacement_vehicle' | 'replacement_vehicle_model'>): string | null {
  if (!row.replacement_vehicle) return null;
  return row.replacement_vehicle_model
    ? `${row.replacement_vehicle} (${row.replacement_vehicle_model})`
    : row.replacement_vehicle;
}

/** "41 completed recovery jobs". */
export function jobCountLabel(total: number): string {
  return `${fmtNumber(total)} completed recovery job${total === 1 ? '' : 's'}`;
}
