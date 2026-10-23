/**
 * Pure logic for the Statements tab. The staff form is masked and typed as
 * `Record<string, unknown>` (shape: src/lib/accidents/sasForm.ts with each
 * NRIC replaced by `nricMasked`), so everything here reads it defensively.
 */
import type { SemanticTone } from '@/components/ui/statusTones';
import type { ReportStatus } from '@/lib/accidents/vocabulary';
import type { StaffStatementDto } from '@/lib/accidents/web/types';

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const recs = (value: unknown): Rec[] => (Array.isArray(value) ? value.map(rec) : []);
const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

export type PersonGroup = 'driver' | 'thirdParty' | 'passenger' | 'injured';
export type RevealTarget = { who: 'driver' } | { who: Exclude<PersonGroup, 'driver'>; id: string };

export interface StatementPerson {
  key: string;
  group: PersonGroup;
  name: string;
  /** Plate for a third party. */
  detail: string | null;
  nricMasked: string | null;
  /** Present when there is a masked NRIC the user could reveal. */
  target: RevealTarget | null;
}

export interface StatementFacts {
  occurredAt: string | null;
  location: string | null;
  driver: StatementPerson | null;
  /** The driver's address on the statement (the one non-company address email may go to). */
  driverEmail: string | null;
  thirdParties: StatementPerson[];
  passengers: StatementPerson[];
  injured: StatementPerson[];
  circumstances: string | null;
}

const GROUP_NAMES: Record<PersonGroup, string> = { driver: 'Driver', thirdParty: 'Third party', passenger: 'Passenger', injured: 'Injured person' };

export function groupName(group: PersonGroup): string {
  return GROUP_NAMES[group];
}

function person(group: Exclude<PersonGroup, 'driver'>, raw: Rec, n: number): StatementPerson {
  const id = str(raw.id);
  const nricMasked = str(raw.nricMasked);
  const name = str(group === 'thirdParty' ? raw.driverName : raw.name) ?? `${GROUP_NAMES[group]} ${n}`;
  return {
    key: `${group}:${id ?? n}`,
    group,
    name,
    detail: group === 'thirdParty' ? str(raw.plate) : null,
    nricMasked,
    target: id && nricMasked ? { who: group, id } : null,
  };
}

function driverOf(raw: Rec): StatementPerson | null {
  const name = str(raw.name);
  const nricMasked = str(raw.nricMasked);
  if (!name && !nricMasked) return null;
  return { key: 'driver', group: 'driver', name: name ?? 'Driver', detail: null, nricMasked, target: nricMasked ? { who: 'driver' } : null };
}

/** Key facts for the statement card, read from the masked form. */
export function statementFacts(form: Rec): StatementFacts {
  const accident = rec(form.accident);
  const parties = rec(form.parties);
  return {
    occurredAt: str(accident.occurredAt),
    location: str(accident.location),
    driver: driverOf(rec(form.driver)),
    driverEmail: str(rec(form.driver).email),
    thirdParties: recs(parties.thirdParties).map((p, i) => person('thirdParty', p, i + 1)),
    passengers: recs(rec(form.conditions).passengers).map((p, i) => person('passenger', p, i + 1)),
    injured: recs(parties.injured).map((p, i) => person('injured', p, i + 1)),
    circumstances: str(rec(form.sketch).circumstances),
  };
}

/** Everyone on the statement with a masked NRIC (driver first). */
export function revealablePeople(facts: StatementFacts): StatementPerson[] {
  return [facts.driver, ...facts.thirdParties, ...facts.passengers, ...facts.injured]
    .filter((p): p is StatementPerson => Boolean(p?.target));
}

export const STATEMENT_STATUS: Record<ReportStatus, { label: string; tone: SemanticTone }> = {
  DRAFT: { label: 'Draft', tone: 'warning' },
  SIGNED: { label: 'Signed', tone: 'success' },
  VOID: { label: 'Void', tone: 'neutral' },
};

const ROLE_LABELS: Record<string, string> = { DRIVER: 'Driver', POLICYHOLDER: 'Policyholder', WITNESS: 'Witness' };
export const signatureRole = (role: string): string => ROLE_LABELS[role] ?? role;

export interface StatementActions {
  /** The masked PDF (NRICs as S****567A) — rendered on demand. */
  openPdf: boolean;
  /** The insurer copy with clear NRICs (reveal-nric; every open audited). */
  openFullPdf: boolean;
  makePdf: boolean;
  continueDraft: boolean;
  email: boolean;
  /** May choose the full-NRIC copy in the email dialog (company addresses only). */
  emailFull: boolean;
  void: boolean;
  reveal: boolean;
}

/** Which actions a statement offers this user. The server re-checks every one. */
export function statementActions(s: Pick<StaffStatementDto, 'status' | 'hasPdf'>, canDo: (action: string) => boolean): StatementActions {
  const signed = s.status === 'SIGNED';
  const reveal = canDo('reveal-nric');
  const email = signed && canDo('email-report');
  return {
    openPdf: signed,
    openFullPdf: signed && reveal,
    makePdf: signed && !s.hasPdf,
    continueDraft: s.status === 'DRAFT' && canDo('report-create'),
    email,
    emailFull: email && reveal,
    void: s.status !== 'VOID' && canDo('report-void'),
    reveal,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_RECIPIENTS = 3;

/** "a@x.com, b@y.com" → 1–3 distinct addresses, or why not. */
export function parseRecipients(text: string): { to: string[]; error: string | null } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const to = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  if (to.length === 0) return { to, error: 'Enter at least one email address' };
  if (to.length > MAX_RECIPIENTS) return { to, error: `Send to at most ${MAX_RECIPIENTS} addresses` };
  const bad = to.find((p) => !EMAIL.test(p) || p.length > 254);
  return { to, error: bad ? `${bad} is not a valid email address` : null };
}
