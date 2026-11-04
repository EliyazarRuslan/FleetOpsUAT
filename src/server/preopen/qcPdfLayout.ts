// Pure print model of the QC Log Summary (spec 2026-11-02 §6): the pre-open
// identity, the Stage 1 findings (answers that are not OK, plus DOT / tread /
// sidewall per wheel), every prep action with its doer AND its verifier kept
// apart (owner decision Q5: separation of duties is visible on the record),
// the QC Lead's typed signature and up to 12 photos (walk-around first, then
// mark photos). Every string is passed through safeLine here, so the renderer
// never meets emoji or control characters.
import { walkaroundAngleLabel } from '@/lib/damageBilling/walkaround';
import { ALL_WHEELS, WHEEL_LABEL } from '@/lib/preopen/tyres';
import type { ActionCategory, ActionStatus } from '@/lib/preopen/types';
import { formatStamp, safeLine } from '@/server/pdf/houseStyle';
import type { PreopenCheckDetail, Stage1Field, Stage1Section } from './detail';
import type { PreopenActionRow } from './rows';

export const MAX_QC_PHOTOS = 12;

const TYRES_SECTION = 'tyres';
/** Sections whose select answers are summarised (tyres get their own table; free-text items are actions). */
const FINDING_SECTIONS: ReadonlySet<string> = new Set(['bodywork', 'interior', 'kit', 'electrical']);
/** Select answers that need no work. */
const OK_CODES: ReadonlySet<string> = new Set(['OK', 'NO', 'NONE', 'PRESENT']);
/** Free-text fields of a findings section that are not answers (the plate is in the details). */
const NOT_ANSWERS: ReadonlySet<string> = new Set(['vehicleNumber']);

const CATEGORY_LABEL: Readonly<Record<ActionCategory, string>> = {
  BODYWORK: 'Bodywork', INTERIOR: 'Interior', TYRES: 'Tyres', KIT: 'Kit',
  ELECTRICAL: 'Electrical', OBSERVATION: 'Observation', OTHER: 'Other',
};
const STATUS_LABEL: Readonly<Record<ActionStatus, string>> = {
  OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done', WAIVED: 'Waived',
};
const DAMAGE_WORD: Readonly<Record<string, string>> = {
  SCRATCH: 'scratch', DENT: 'dent', CRACK: 'crack', CHIP: 'chip', STAIN: 'stain', TEAR: 'tear', MISSING: 'missing', OTHER: 'damage',
};

interface QcMark { id: string; zone: string | null; damageType: string }
interface QcPhoto { url: string; kind: string; angle: string | null; markId: string | null }

/** What the layout reads from a check (a PreopenCheckDetail satisfies it). */
export interface QcLayoutDetail extends Pick<PreopenCheckDetail, 'ref' | 'vehicleNumber' | 'submittedByName' | 'submittedAt'> {
  formSections: readonly Stage1Section[];
  actions: readonly PreopenActionRow[];
  stage1: { marks: readonly QcMark[]; photos: readonly QcPhoto[] } | null;
}

export interface QcSigner { name: string; signedAt: string }

export interface QcLayoutAction {
  label: string;
  category: string;
  status: string;
  /** Doer, time, then the done note or waive reason. */
  done: string[];
  /** Verifier and time. */
  verified: string[];
  workshop: string;
}

export interface QcLayout {
  title: string;
  ref: string;
  subline: string;
  identity: string[];
  details: Array<readonly [string, string]>;
  /** [section, item, answer] for each answer that is not OK. */
  findings: Array<readonly [string, string, string]>;
  /** [wheel, DOT, tread, sidewall]. */
  tyres: Array<readonly [string, string, string, string]>;
  actions: QcLayoutAction[];
  signature: { name: string; signedAt: string };
  photos: Array<{ url: string; caption: string }>;
  statement: string[];
}

const DASH = '-';
/** WinAnsi-safe (safeLine), single-spaced and trimmed. */
const clean = (text: string): string => safeLine(text).replace(/\s+/g, ' ').trim();
const stamp = (iso: string | null): string => (iso && formatStamp(iso) ? `${formatStamp(iso)} SGT` : DASH);
/** `NEEDS_CLEANING` → `Needs cleaning`. */
const humanize = (code: string): string => {
  if (code.toUpperCase() === 'OK') return 'OK';
  const words = code.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const who = (name: string | null, id: number | null): string =>
  name?.trim() || (id === null ? DASH : `User #${id}`);

function finding(section: Stage1Section, field: Stage1Field): readonly [string, string, string] | null {
  if (NOT_ANSWERS.has(field.key) || field.value === null) return null;
  if (OK_CODES.has(field.value.toUpperCase())) return null;
  const answer = humanize(field.value);
  return [clean(section.title), clean(field.label), clean(field.detail ? `${answer}: ${field.detail}` : answer)];
}

function findings(sections: readonly Stage1Section[]): QcLayout['findings'] {
  return sections
    .filter((s) => FINDING_SECTIONS.has(s.key))
    .flatMap((s) => s.fields.map((f) => finding(s, f)))
    .filter((row): row is readonly [string, string, string] => row !== null);
}

function tyreRows(sections: readonly Stage1Section[]): QcLayout['tyres'] {
  const fields = sections.find((s) => s.key === TYRES_SECTION)?.fields ?? [];
  const value = (key: string): string | null => fields.find((f) => f.key === key)?.value ?? null;
  return ALL_WHEELS.map((wheel) => {
    const tread = value(`tread${wheel}`);
    const sidewall = value(`sidewall${wheel}`);
    return [
      WHEEL_LABEL[wheel],
      clean(value(`dot${wheel}`) ?? DASH),
      tread === null ? DASH : clean(`${tread} mm`),
      sidewall === null ? DASH : clean(humanize(sidewall)),
    ] as const;
  });
}

function actionRow(a: PreopenActionRow): QcLayoutAction {
  const note = a.status === 'WAIVED' ? a.waiveReason && `Reason: ${a.waiveReason}` : a.doneNote && `Note: ${a.doneNote}`;
  return {
    label: clean(a.label),
    category: CATEGORY_LABEL[a.category],
    status: STATUS_LABEL[a.status],
    done: [who(a.doneByName, a.doneBy), stamp(a.doneAt), ...(note ? [note] : [])].map(clean),
    verified: [who(a.verifiedByName, a.verifiedBy), stamp(a.verifiedAt)].map(clean),
    workshop: clean(a.workshopJobId ?? DASH),
  };
}

function photoList(stage1: QcLayoutDetail['stage1']): QcLayout['photos'] {
  if (!stage1) return [];
  const markNo = new Map(stage1.marks.map((m, i) => [m.id, i + 1]));
  const walks = stage1.photos.filter((p) => p.kind === 'WALKAROUND');
  const marks = stage1.photos.filter((p) => p.kind !== 'WALKAROUND' && p.markId !== null && markNo.has(p.markId));
  return [...walks, ...marks].slice(0, MAX_QC_PHOTOS).map((p, i) => {
    const mark = p.markId ? stage1.marks.find((m) => m.id === p.markId) : undefined;
    const what = mark
      ? `Mark ${markNo.get(mark.id)} · ${mark.zone?.trim() || 'Unplaced'} · ${DAMAGE_WORD[mark.damageType] ?? 'damage'}`
      : `Walk-around · ${walkaroundAngleLabel(p.angle) || 'photo'}`;
    return { url: p.url, caption: clean(`Photo ${i + 1} · ${what}`) };
  });
}

export function buildQcLayout(detail: QcLayoutDetail, signer: QcSigner): QcLayout {
  const plate = clean(detail.vehicleNumber);
  const ref = clean(detail.ref);
  const signedAt = stamp(signer.signedAt);
  return {
    title: 'PRE-OPEN QC LOG SUMMARY',
    ref,
    subline: `Signed ${signedAt}`,
    identity: [plate, 'Ready for Delivery'],
    details: [
      ['Vehicle', plate],
      ['Pre-open ref', ref],
      ['Submitted by', clean(detail.submittedByName?.trim() || DASH)],
      ['Submitted at', stamp(detail.submittedAt)],
    ],
    findings: findings(detail.formSections),
    tyres: tyreRows(detail.formSections),
    actions: detail.actions.map(actionRow),
    signature: { name: clean(signer.name), signedAt },
    photos: photoList(detail.stage1),
    statement: [
      'Every prep action above was completed or waived, then verified by a QC Lead other than the person who completed or waived it.',
      'This summary records the vehicle as Ready for Delivery for one handover. A later return of the vehicle lapses it.',
    ],
  };
}
