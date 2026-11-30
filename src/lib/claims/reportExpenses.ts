import { isSafeUploadUrl } from '@/lib/detailingAttachments';

/**
 * One vehicle expense as filed on the mobile detailing form
 * (detailing_reports.vehicle_expenses JSON). Amount is SGD (money convention:
 * 2dp, never cents).
 */
export interface ReportExpense {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
  /** Receipt photos — only safe /uploads/ paths survive the parse. */
  photoUrls: string[];
}

function toExpense(r: unknown): ReportExpense[] {
  if (typeof r !== 'object' || r === null) return [];
  const rec = r as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type.trim() : '';
  const amount = Number(rec.amount);
  if (!type || !Number.isFinite(amount)) return [];
  const forVehicle = rec.forVehicle === 'USER' || rec.forVehicle === 'REPLACEMENT' ? rec.forVehicle : undefined;
  const vehicleNumber = typeof rec.vehicleNumber === 'string' && rec.vehicleNumber.trim() ? rec.vehicleNumber.trim() : undefined;
  const photoUrls = Array.isArray(rec.photoUrls)
    ? rec.photoUrls.filter((u): u is string => typeof u === 'string' && isSafeUploadUrl(u))
    : [];
  return [{
    type,
    amount,
    billableToCustomer: rec.billableToCustomer === true,
    ccrClaim: rec.ccrClaim === true,
    ...(forVehicle ? { forVehicle } : {}),
    ...(vehicleNumber ? { vehicleNumber } : {}),
    photoUrls,
  }];
}

/** Defensive parse of detailing_reports.vehicle_expenses — bad rows are dropped, never thrown. */
export function parseReportExpenses(raw: string | null | undefined): ReportExpense[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.flatMap(toExpense) : [];
  } catch {
    return [];
  }
}
