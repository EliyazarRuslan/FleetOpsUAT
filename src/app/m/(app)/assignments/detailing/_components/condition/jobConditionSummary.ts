// One stage's state as the job form's chip shows it, from the voucher's
// GET /conditions slice for that section. Pure.
import type { ApiMark, ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';

export type StageState = 'none' | 'recorded' | 'signed';

export interface StageSummary {
  state: StageState;
  line: string;
}

const NOT_RECORDED = 'Not recorded';
const NO_NEW_DAMAGE = 'No new damage';

/** "3 marks" — every mark still on the vehicle (resolved ones are gone). */
function markCount(marks: readonly ApiMark[]): string {
  const shown = marks.filter((m) => m.status !== 'RESOLVED').length;
  return shown === 0 ? NO_NEW_DAMAGE : `${shown} mark${shown === 1 ? '' : 's'}`;
}

/** "3 marks · 1 new" — the new count only when there is one. */
function recordedLine(marks: readonly ApiMark[]): string {
  const fresh = marks.filter((m) => m.status === 'NEW').length;
  const count = markCount(marks);
  return fresh > 0 ? `${count} · ${fresh} new` : count;
}

/** "Not recorded" · "No new damage" · "3 marks · 1 new" · "Signed · 3 marks" */
export function stageSummary(section: ConditionsSection | null): StageSummary {
  const condition = section?.condition ?? null;
  if (section?.locked) {
    return { state: 'signed', line: condition ? `Signed · ${markCount(condition.marks)}` : 'Signed' };
  }
  if (!condition) return { state: 'none', line: NOT_RECORDED };
  return { state: 'recorded', line: recordedLine(condition.marks) };
}
