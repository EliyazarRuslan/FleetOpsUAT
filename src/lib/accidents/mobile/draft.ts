/**
 * Client-side SAS draft model (spec 2026-10-23 §4). The phone holds the form
 * as the lenient draft shape. NRIC rule (offline "never persist PII"):
 *  - the server only ever returns masks; a typed NRIC lives in memory only;
 *  - a live autosave sends it, then the phone forgets it (keeps the mask);
 *  - anything written to the offline queue has every NRIC stripped, so the
 *    stored one is kept server-side and nothing clear lands in IndexedDB.
 * Pure — no React, no storage.
 */
import { maskNric } from '@/lib/pii/nric';
import type { SasDraft } from '@/lib/accidents/sasForm';

export type DraftForm = SasDraft;
type Person = { id: string; nric?: string; nricMasked?: string };
type ThirdParty = { id: string; driverNric?: string; nricMasked?: string };

export type PersonGroup = 'passengers' | 'injured' | 'thirdParties';

/** Masks of NRICs the server already holds: `driver`, or `<group>:<personId>`. */
export type NricMasks = Record<string, string>;

export const maskKey = (group: PersonGroup | 'driver', id?: string): string => (group === 'driver' ? 'driver' : `${group}:${id}`);

const NRIC_KEY: Record<PersonGroup, 'nric' | 'driverNric'> = { passengers: 'nric', injured: 'nric', thirdParties: 'driverNric' };

function strip<T extends object>(o: T, ...keys: string[]): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as T;
}

function peopleOf(form: DraftForm, group: PersonGroup): Array<Person & ThirdParty> {
  const list = group === 'passengers' ? form.conditions?.passengers : form.parties?.[group];
  return (list ?? []) as Array<Person & ThirdParty>;
}

/** Server DTO form (masks + origin) → editable form + masks. */
export function fromServerForm(raw: Record<string, unknown>): { form: DraftForm; masks: NricMasks } {
  const masks: NricMasks = {};
  const src = strip(raw, 'origin') as DraftForm & { driver?: { nricMasked?: string } };
  const form: DraftForm = { ...src };
  if (src.driver) {
    if (src.driver.nricMasked) masks.driver = src.driver.nricMasked;
    form.driver = strip(src.driver, 'nricMasked', 'nric');
  }
  const clean = (group: PersonGroup) => peopleOf(src, group).map((p) => {
    if (p.nricMasked) masks[maskKey(group, p.id)] = p.nricMasked;
    return strip(p, 'nricMasked', 'enc', NRIC_KEY[group]);
  });
  if (src.conditions) form.conditions = { ...src.conditions, ...(src.conditions.passengers ? { passengers: clean('passengers') as never } : {}) };
  if (src.parties) {
    form.parties = {
      ...src.parties,
      ...(src.parties.thirdParties ? { thirdParties: clean('thirdParties') as never } : {}),
      ...(src.parties.injured ? { injured: clean('injured') as never } : {}),
    };
  }
  return { form, masks };
}

/** Every NRIC typed on this phone and not yet saved: `maskKey` → clear value. */
export function typedNrics(form: DraftForm): Record<string, string> {
  const out: Record<string, string> = {};
  if (form.driver?.nric) out.driver = form.driver.nric;
  for (const group of ['passengers', 'injured', 'thirdParties'] as const) {
    for (const p of peopleOf(form, group)) {
      const v = p[NRIC_KEY[group]];
      if (v) out[maskKey(group, p.id)] = v;
    }
  }
  return out;
}

function mapPeople(form: DraftForm, fn: (p: Person & ThirdParty, group: PersonGroup) => Person & ThirdParty): DraftForm {
  const next: DraftForm = { ...form };
  const map = (group: PersonGroup) => peopleOf(form, group).map((p) => fn(p, group));
  if (form.conditions?.passengers) next.conditions = { ...form.conditions, passengers: map('passengers') as never };
  if (form.parties) {
    next.parties = {
      ...form.parties,
      ...(form.parties.thirdParties ? { thirdParties: map('thirdParties') as never } : {}),
      ...(form.parties.injured ? { injured: map('injured') as never } : {}),
    };
  }
  return next;
}

/**
 * The PATCH body's form. `withNric: false` (anything bound for the offline
 * queue) drops every NRIC so the server keeps what it has; `true` sends the
 * typed ones (a blank typed value is never sent — clearing needs the office).
 */
export function patchForm(form: DraftForm, withNric: boolean): DraftForm {
  const keep = (v: string | undefined) => withNric && Boolean(v);
  const next = mapPeople(form, (p, group) => (keep(p[NRIC_KEY[group]]) ? p : strip(p, NRIC_KEY[group])));
  if (form.driver) next.driver = keep(form.driver.nric) ? form.driver : strip(form.driver, 'nric');
  return next;
}

/** After a live save carried the typed NRICs: forget them, remember their masks. */
export function forgetSavedNrics(form: DraftForm, masks: NricMasks, saved: Record<string, string>): { form: DraftForm; masks: NricMasks } {
  const nextMasks = { ...masks };
  for (const [key, value] of Object.entries(saved)) nextMasks[key] = maskNric(value);
  const unchanged = (key: string, v: string | undefined) => v !== undefined && saved[key] === v;
  const next = mapPeople(form, (p, group) => (unchanged(maskKey(group, p.id), p[NRIC_KEY[group]]) ? strip(p, NRIC_KEY[group]) : p));
  if (form.driver && unchanged('driver', form.driver.nric)) next.driver = strip(form.driver, 'nric');
  return { form: next, masks: nextMasks };
}
