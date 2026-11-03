// SAS form ⇄ stored form. Clear NRICs never reach the database or an API
// response: the driver's goes to fc_accident_reports.driver_nric_enc (VARBINARY
// + key id), every other person's to an `enc` sub-object inside form_data, and
// each carries a `nricMasked` for display. Ciphertexts are bound (AAD) to the
// report AND the person, so a token cannot be moved to another report or
// person. Clients only ever see masks, so a section re-sent without an NRIC
// keeps the stored one; '' clears it.
import { maskNric } from '@/lib/pii/nric';
import type { SasDraft } from '@/lib/accidents/sasForm';
import { decryptPii, encryptPii, openPiiToken, sealPiiToken, type SealedPii } from '@/server/pii/nricCrypto';

type Driver = NonNullable<SasDraft['driver']>;
type Conditions = NonNullable<SasDraft['conditions']>;
type Passenger = NonNullable<Conditions['passengers']>[number];
type ThirdParty = NonNullable<NonNullable<SasDraft['parties']>['thirdParties']>[number];
type Injured = NonNullable<NonNullable<SasDraft['parties']>['injured']>[number];

interface Sealed {
  nricMasked?: string;
  enc?: { nric?: string };
}
export type StoredPassenger = Omit<Passenger, 'nric'> & Sealed;
export type StoredThirdParty = Omit<ThirdParty, 'driverNric'> & Sealed;
export type StoredInjured = Omit<Injured, 'nric'> & Sealed;
export type StoredDriver = Omit<Driver, 'nric'> & { nricMasked?: string };

/** Where a statement was started from — set by the server at create, never by a client patch. */
export type ReportOrigin = { kind: 'JOB'; id: string } | { kind: 'RECOVERY'; id: string } | { kind: 'STANDALONE' };

export interface StoredForm extends Omit<SasDraft, 'driver' | 'conditions' | 'parties'> {
  driver?: StoredDriver;
  conditions?: Omit<Conditions, 'passengers'> & { passengers?: StoredPassenger[] };
  parties?: { thirdParties?: StoredThirdParty[]; injured?: StoredInjured[]; notes?: string };
  origin?: ReportOrigin;
  /** Newest phone edit stamp applied (server bookkeeping — never shown, never signed). */
  clientSeq?: number;
}

export const EMPTY_STORED: StoredForm = {};

export type PersonGroup = 'thirdParty' | 'passenger' | 'injured';
export type RevealWho = { who: 'driver' } | { who: PersonGroup; id: string };

const driverContext = (reportId: string) => `accident-report:${reportId}:driver`;
const personContext = (reportId: string, group: PersonGroup, id: string) => `accident-report:${reportId}:${group}:${id}`;

/** Seal one repeating person; `key` is where the clear NRIC sits on the input. */
function sealPerson<P extends { id: string }, K extends keyof P & string>(
  person: P, key: K, prev: Sealed | undefined, context: string,
): Omit<P, K> & Sealed {
  const { [key]: nric, ...rest } = person;
  if (nric === undefined) {
    return { ...rest, ...(prev?.enc ? { enc: prev.enc, nricMasked: prev.nricMasked } : {}) };
  }
  if (nric === '') return rest;
  const clear = String(nric);
  return { ...rest, nricMasked: maskNric(clear), enc: { nric: sealPiiToken(clear, context) } };
}

function sealGroup<P extends { id: string }, K extends keyof P & string>(
  people: P[] | undefined, key: K, prev: Array<Sealed & { id: string }> | undefined, reportId: string, group: PersonGroup,
): Array<Omit<P, K> & Sealed> | undefined {
  if (!people) return undefined;
  const byId = new Map((prev ?? []).map((p) => [p.id, p]));
  return people.map((p) => sealPerson(p, key, byId.get(p.id), personContext(reportId, group, p.id)));
}

function sealDriver(
  patch: Driver, prev: StoredDriver | undefined, prevBlob: SealedPii | null, reportId: string,
): { driver: StoredDriver; blob: SealedPii | null } {
  const { nric, ...rest } = patch;
  if (nric === undefined) {
    return { driver: { ...rest, ...(prevBlob && prev?.nricMasked ? { nricMasked: prev.nricMasked } : {}) }, blob: prevBlob };
  }
  if (nric === '') return { driver: rest, blob: null };
  return { driver: { ...rest, nricMasked: maskNric(nric) }, blob: encryptPii(nric, driverContext(reportId)) };
}

/** Sections with no NRIC: a patch replaces the stored section whole. */
const PLAIN_SECTIONS = ['accident', 'checklist', 'declaration', 'insured'] as const;

/**
 * The sketch file is set ONLY by its upload route (attachSketch): a client
 * patch's `url` is dropped and the stored one kept, so a draft can never point
 * its sketch (and the PDF) at another file.
 */
function mergeSketch(prev: StoredForm['sketch'], patch: NonNullable<SasDraft['sketch']>): StoredForm['sketch'] {
  const rest = omitKeys(patch, 'url');
  return prev?.url ? { ...rest, url: prev.url } : rest;
}

/** Apply a draft patch (whole sections) to the stored form, sealing every NRIC. */
export function mergeAndSeal(
  prev: StoredForm, prevDriver: SealedPii | null, patch: SasDraft, reportId: string,
): { form: StoredForm; driver: SealedPii | null } {
  const form: StoredForm = { ...prev };
  let driver = prevDriver;
  for (const key of PLAIN_SECTIONS) {
    if (patch[key] !== undefined) Object.assign(form, { [key]: patch[key] });
  }
  if (patch.sketch !== undefined) form.sketch = mergeSketch(prev.sketch, patch.sketch);
  if (patch.driver !== undefined) {
    const sealed = sealDriver(patch.driver, prev.driver, prevDriver, reportId);
    form.driver = sealed.driver;
    driver = sealed.blob;
  }
  if (patch.conditions !== undefined) {
    const { passengers, ...rest } = patch.conditions;
    const sealed = sealGroup(passengers, 'nric', prev.conditions?.passengers, reportId, 'passenger');
    form.conditions = { ...rest, ...(sealed ? { passengers: sealed } : {}) };
  }
  if (patch.parties !== undefined) {
    const tp = sealGroup(patch.parties.thirdParties, 'driverNric', prev.parties?.thirdParties, reportId, 'thirdParty');
    const inj = sealGroup(patch.parties.injured, 'nric', prev.parties?.injured, reportId, 'injured');
    const notes = patch.parties.notes;
    form.parties = { ...(tp ? { thirdParties: tp } : {}), ...(inj ? { injured: inj } : {}), ...(notes !== undefined ? { notes } : {}) };
  }
  return { form, driver };
}

function omitKeys<T extends object, K extends keyof T>(obj: T, ...keys: K[]): Omit<T, K> {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}

function openPerson<S extends Sealed & { id: string }>(p: S, key: string, reportId: string, group: PersonGroup) {
  const rest = omitKeys(p, 'enc', 'nricMasked');
  return p.enc?.nric ? { ...rest, [key]: openPiiToken(p.enc.nric, personContext(reportId, group, p.id)) } : rest;
}

/** Stored → clear form (server-only: strict validation at signing, the PDF renderer). Throws on tampering. */
export function openForm(stored: StoredForm, driverBlob: SealedPii | null, reportId: string): SasDraft {
  const out: Record<string, unknown> = omitKeys(stored, 'origin', 'clientSeq');
  if (stored.driver) {
    const rest = omitKeys(stored.driver, 'nricMasked');
    out.driver = driverBlob ? { ...rest, nric: decryptPii(driverBlob, driverContext(reportId)) } : rest;
  }
  if (stored.conditions) {
    const { passengers, ...rest } = stored.conditions;
    out.conditions = { ...rest, ...(passengers ? { passengers: passengers.map((p) => openPerson(p, 'nric', reportId, 'passenger')) } : {}) };
  }
  if (stored.parties) {
    const { thirdParties, injured } = stored.parties;
    out.parties = {
      ...stored.parties,
      ...(thirdParties ? { thirdParties: thirdParties.map((p) => openPerson(p, 'driverNric', reportId, 'thirdParty')) } : {}),
      ...(injured ? { injured: injured.map((p) => openPerson(p, 'nric', reportId, 'injured')) } : {}),
    };
  }
  return out as SasDraft;
}

const stripEnc = <S extends Sealed>(p: S): Omit<S, 'enc'> => omitKeys(p, 'enc');

export type MaskedForm = ReturnType<typeof maskedForm>;

/** What any API may return: masks only, no ciphertext. */
export function maskedForm(stored: StoredForm) {
  const { conditions, parties, ...rest } = omitKeys(stored, 'clientSeq');
  return {
    ...rest,
    ...(conditions ? { conditions: { ...conditions, passengers: conditions.passengers?.map(stripEnc) } } : {}),
    ...(parties ? { parties: { ...parties, thirdParties: parties.thirdParties?.map(stripEnc), injured: parties.injured?.map(stripEnc) } } : {}),
  };
}

/** Clear NRIC of one person (for the audited reveal), or null when none is stored. */
export function revealTarget(stored: StoredForm, driverBlob: SealedPii | null, reportId: string, target: RevealWho): string | null {
  if (target.who === 'driver') return driverBlob ? decryptPii(driverBlob, driverContext(reportId)) : null;
  const group = {
    thirdParty: stored.parties?.thirdParties,
    passenger: stored.conditions?.passengers,
    injured: stored.parties?.injured,
  }[target.who];
  const token = group?.find((p) => p.id === target.id)?.enc?.nric;
  return token ? openPiiToken(token, personContext(reportId, target.who, target.id)) : null;
}
