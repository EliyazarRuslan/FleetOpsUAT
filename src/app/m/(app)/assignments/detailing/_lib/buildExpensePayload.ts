import type { VehicleExpenseRow } from '../_components/types';

export interface ExpensePayloadRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  photoUrls: string[];
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}

/**
 * Form rows → submit payload. Untouched blank rows are dropped. The plate is
 * snapshotted here from the role so the filed report stays readable even if
 * the job's replacement changes later.
 */
export function buildExpensePayload(
  rows: readonly VehicleExpenseRow[],
  plates: { userVehicle: string; replacementVehicle: string },
): ExpensePayloadRow[] {
  return rows.flatMap((r) => {
    const amount = Number.parseFloat(r.amount);
    const isEmpty =
      !r.type && !r.amount.trim() && r.billable === '' && r.ccrClaim === '' && r.photoUrls.length === 0;
    if (isEmpty || !r.type || !Number.isFinite(amount)) return [];
    const plate =
      r.forVehicle === 'USER' ? plates.userVehicle.trim()
      : r.forVehicle === 'REPLACEMENT' ? plates.replacementVehicle.trim()
      : '';
    return [{
      type: r.type,
      amount,
      billableToCustomer: r.billable === 'YES',
      ccrClaim: r.ccrClaim === 'YES',
      photoUrls: r.photoUrls,
      ...(r.forVehicle ? { forVehicle: r.forVehicle } : {}),
      ...(plate ? { vehicleNumber: plate.toUpperCase() } : {}),
    }];
  });
}
