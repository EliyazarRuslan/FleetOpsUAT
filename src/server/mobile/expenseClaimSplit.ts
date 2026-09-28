/** One expense row as filed by the mobile form (post-zod shape). */
export interface FiledExpenseRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  photoUrls: string[];
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}

export interface ExpenseBucket {
  declared: boolean;
  amount: number | null;
  remarks: string | null;
}

const REMARKS_MAX = 1000;

const bucket = (rows: FiledExpenseRow[]): ExpenseBucket => {
  if (rows.length === 0) return { declared: false, amount: null, remarks: null };
  const plate = rows.find((r) => r.vehicleNumber)?.vehicleNumber;
  const items = rows.map((r) => `${r.type} $${r.amount.toFixed(2)}`);
  return {
    declared: true,
    amount: Number(rows.reduce((sum, r) => sum + r.amount, 0).toFixed(2)),
    remarks: [plate, ...items].filter(Boolean).join(' · ').slice(0, REMARKS_MAX),
  };
};

/**
 * CCR-claim expense rows → the runner claim's user-vehicle / replacement
 * buckets (fc_runner_submissions.veh_expense_* / rpl_expense_*). Rows with no
 * vehicle chosen count as the user's vehicle.
 */
export function splitExpenseClaims(
  rows: readonly FiledExpenseRow[] | undefined,
): { veh: ExpenseBucket; rpl: ExpenseBucket } {
  const claimed = (rows ?? []).filter((r) => r.ccrClaim);
  return {
    veh: bucket(claimed.filter((r) => r.forVehicle !== 'REPLACEMENT')),
    rpl: bucket(claimed.filter((r) => r.forVehicle === 'REPLACEMENT')),
  };
}
