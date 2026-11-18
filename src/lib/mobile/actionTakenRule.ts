// Action Taken belongs to recovery work only (what the SRT did on site). A
// detailing visit does not ask for it: the field is not shown on the phone
// and is never required, on the phone or on the server.
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { DEFAULT_FORM_RULES, type FormRules } from '@/lib/formRules/catalog';

export interface VisitNature {
  timeSlot: string | null | undefined;
  /** Job ref (CRSR… = recovery / breakdown). */
  detailNo: string | null | undefined;
  /** The visit's pair seq; null = no pair (legacy job). */
  visitSeq: number | null | undefined;
  visitScope: string | null | undefined;
}

/**
 * Recovery work: a Recovery / Breakdown lane job's original scope (seq 1, or
 * no pair) and its Return Vehicle leg. A scope added later is detailing work.
 * Mirrors `isRecoveryVisit` in the phone's detailingFormFlags.
 */
export function isRecoveryVisitOf(v: VisitNature): boolean {
  const lane = v.timeSlot === 'BREAKDOWN' || (v.detailNo ?? '').toUpperCase().startsWith('CRSR');
  if (!lane) return false;
  return v.visitSeq == null || (v.visitSeq || 1) <= 1 || isReturnVehicleScope(v.visitScope);
}

/** The rules a visit is held to: Action Taken drops out unless it is recovery work. */
export function scopeActionTaken(rules: FormRules | undefined, recoveryVisit: boolean): FormRules {
  const base = rules ?? DEFAULT_FORM_RULES;
  if (recoveryVisit) return base;
  return { ...base, 'mobile-detailing-job': { ...base['mobile-detailing-job'], actionTaken: false } };
}
