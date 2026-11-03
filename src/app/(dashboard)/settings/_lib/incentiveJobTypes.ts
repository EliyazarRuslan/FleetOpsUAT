/**
 * Job types an incentive rule can pay on. Rules match `jobs.job_type` (see
 * createIncentiveForJob), so the value must be the engine code, not a Settings
 * → Job Types label. Mirrors JOB_TYPES in src/app/api/jobs/route.ts — keep the
 * two in step when a job type is added.
 */
export const ENGINE_JOB_TYPES = [
  'OPEN_RENTAL', 'CLOSE_RENTAL', 'REPLACEMENT_DELIVERY', 'WORKSHOP_SEND',
  'LTA_INSPECTION', 'SERVICING', 'BREAKDOWN_RESPONSE', 'RECOVERY',
  'WASH', 'EXCHANGE', 'TEST_DRIVE', 'AD_HOC', 'DETAILING', 'QC_INSPECTION',
  'COLLECTION', 'DELIVERY', 'REPLACEMENT',
  'OPEN_RENTAL_HANDOFF', 'SELF_COLLECT_PREP',
] as const;

const ACRONYMS = new Set(['LTA', 'QC', 'SRT', 'CCR', 'CCE']);

/** "LTA_INSPECTION" → "LTA inspection". */
export function jobTypeLabel(code: string): string {
  const words = code.trim().split(/[_\s]+/).filter(Boolean);
  return words
    .map((w, i) => {
      const upper = w.toUpperCase();
      if (ACRONYMS.has(upper)) return upper;
      const lower = w.toLowerCase();
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
}

export interface JobTypeOption {
  value: string;
  label: string;
  hint: string;
}

/** Engine job types plus any code already used by a saved rule, sorted by label. */
export function incentiveJobTypeOptions(ruleJobTypes: readonly string[]): JobTypeOption[] {
  const codes = new Set<string>(ENGINE_JOB_TYPES);
  for (const code of ruleJobTypes) if (code.trim()) codes.add(code.trim());
  return [...codes]
    .map((code) => ({ value: code, label: jobTypeLabel(code), hint: code }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
