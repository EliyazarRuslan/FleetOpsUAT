/**
 * The seven SAS capture steps (spec 2026-10-23 §4) and what each still needs
 * before the driver can sign. Completeness is the strict sign schema itself,
 * run on a probe of the draft: NRICs the server already holds (masks) and a
 * sketch already uploaded count as present. Pure.
 */
import { sasSignSchema } from '@/lib/accidents/sasForm';
import { maskKey, type DraftForm, type NricMasks } from './draft';

export const STEPS = [
  { id: 'accident', label: 'Accident' },
  { id: 'driver', label: 'Driver' },
  { id: 'conditions', label: 'Conditions' },
  { id: 'parties', label: 'Other parties' },
  { id: 'sketch', label: 'Sketch & story' },
  { id: 'photos', label: 'Photos' },
  { id: 'review', label: 'Review & sign' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

const SECTION_STEP: Record<string, StepId> = {
  accident: 'accident', driver: 'driver', conditions: 'conditions', parties: 'parties', sketch: 'sketch', declaration: 'review',
};

/** A checksum-valid stand-in for an NRIC the server already holds (never sent anywhere). */
const HELD_NRIC = 'S1234567D';
const HELD_SKETCH = '/uploads/accident-reports/held.png';

export interface Issue {
  step: StepId;
  path: string;
  message: string;
}

type People = Array<{ id: string; nric?: string; driverNric?: string }>;

function heldPeople(list: People | undefined, group: 'passengers' | 'injured' | 'thirdParties', masks: NricMasks, key: 'nric' | 'driverNric') {
  return list?.map((p) => (!p[key] && masks[maskKey(group, p.id)] ? { ...p, [key]: HELD_NRIC } : p));
}

/** The draft as the server would see it at signing time. */
export function probeForm(form: DraftForm, masks: NricMasks, hasSketch: boolean, witness: string): Record<string, unknown> {
  const driverNric = form.driver?.nric || (masks.driver ? HELD_NRIC : undefined);
  return {
    ...form,
    driver: form.driver ? { ...form.driver, ...(driverNric ? { nric: driverNric } : {}) } : undefined,
    conditions: form.conditions && { ...form.conditions, passengers: heldPeople(form.conditions.passengers, 'passengers', masks, 'nric') },
    parties: form.parties && {
      ...form.parties,
      thirdParties: heldPeople(form.parties.thirdParties, 'thirdParties', masks, 'driverNric'),
      injured: heldPeople(form.parties.injured, 'injured', masks, 'nric'),
    },
    sketch: { ...form.sketch, ...(hasSketch ? { url: HELD_SKETCH } : {}) },
    declaration: { ...form.declaration, witnessedBy: witness },
  };
}

const READABLE: Record<string, string> = {
  'Invalid input': 'Answer this',
  'Required': 'Answer this',
};

function message(raw: string): string {
  if (/expected .* received undefined/i.test(raw) || /^Invalid input/.test(raw)) return 'Answer this';
  return READABLE[raw] ?? raw;
}

/** Everything still missing / invalid, attributed to its step. */
export function signIssues(form: DraftForm, masks: NricMasks, hasSketch: boolean, witness: string): Issue[] {
  const result = sasSignSchema.safeParse(probeForm(form, masks, hasSketch, witness));
  if (result.success) return [];
  return result.error.issues.map((i) => ({
    step: SECTION_STEP[String(i.path[0])] ?? 'review',
    path: i.path.join('.'),
    message: message(i.message),
  }));
}

export function issuesByStep(issues: readonly Issue[]): Record<StepId, Issue[]> {
  const out = Object.fromEntries(STEPS.map((s) => [s.id, [] as Issue[]])) as Record<StepId, Issue[]>;
  for (const i of issues) out[i.step].push(i);
  return out;
}
