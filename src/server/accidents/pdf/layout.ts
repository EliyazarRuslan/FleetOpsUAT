// Pure print model of a signed SAS statement (spec 2026-10-23 §2.2, §4): every
// field of the GIA paper form in its order, in FleetOps house style. Two
// variants: FULL (the insurer copy — reveal-nric staff only, audited) and
// MASKED (everyone else: mobile, the driver, staff without reveal-nric), whose
// form went through maskSasNrics() first. Built server-side only.
import { maskNric } from '@/lib/pii/nric';
import type { SasDraft } from '@/lib/accidents/sasForm';
import { formatStamp } from '@/server/pdf/houseStyle';
import type { SignatureEnvelope } from '../reports';

export type Row = readonly [label: string, value: string];

export interface Block {
  title: string;
  rows: Row[];
}

export interface SignatureSlot {
  label: string;
  /** Stored PNG to print (already hash-verified by the loader), if signed. */
  url: string | null;
  name: string;
  signedAt: string;
}

export interface SasPdfLayout {
  title: string;
  ref: string;
  subline: string;
  identity: string[];
  blocks: Block[];
  circumstances: string;
  signatures: SignatureSlot[];
  integrity: string;
}

export interface LayoutInput {
  form: SasDraft;
  incidentNo: string | null;
  vehicleNo: string | null;
  reportId: string;
  signatures: SignatureEnvelope | null;
  signedAt: Date | null;
  attachmentCounts: Partial<Record<string, number>>;
  /** FULL = insurer copy with clear NRICs; MASKED = `S****567A` everywhere. Default FULL. */
  variant?: PdfVariant;
}

export type PdfVariant = 'FULL' | 'MASKED';

const NRIC_SHAPE = /^[STFGM]\d{7}[A-Z]$/i;
const masked = (v: string | undefined): string | undefined => (v ? maskNric(v) : v);

/** The opened form with every NRIC masked (an owner ROC that is an NRIC included). */
export function maskSasNrics(form: SasDraft): SasDraft {
  const roc = form.insured?.roc;
  return {
    ...form,
    ...(form.driver ? { driver: { ...form.driver, nric: masked(form.driver.nric) } } : {}),
    ...(form.insured ? { insured: { ...form.insured, roc: roc && NRIC_SHAPE.test(roc.trim()) ? maskNric(roc) : roc } } : {}),
    ...(form.conditions ? {
      conditions: { ...form.conditions, passengers: form.conditions.passengers?.map((p) => ({ ...p, nric: masked(p.nric) })) },
    } : {}),
    ...(form.parties ? {
      parties: {
        ...form.parties,
        thirdParties: form.parties.thirdParties?.map((t) => ({ ...t, driverNric: masked(t.driverNric) })),
        injured: form.parties.injured?.map((p) => ({ ...p, nric: masked(p.nric) })),
      },
    } : {}),
  };
}

type Clear = SasDraft;
type Person = NonNullable<NonNullable<Clear['parties']>['injured']>[number];
type ThirdParty = NonNullable<NonNullable<Clear['parties']>['thirdParties']>[number];

const LABELS: Record<string, string> = {
  CLEAR: 'Clear', CLOUDY: 'Cloudy', RAINY: 'Raining', HEAVY_RAIN: 'Heavy rain', OTHER: 'Others',
  DRY: 'Dry', WET: 'Wet', OILY: 'Oily', GRAVEL: 'Gravel',
  MALE: 'Male', FEMALE: 'Female', INDOOR: 'Indoor', OUTDOOR: 'Outdoor',
  OWN: 'Own policy', THIRD_PARTY: 'Third party', RECORD_ONLY: 'Record purpose only',
  COMPREHENSIVE: 'Comprehensive', TPFT: 'Third party fire & theft', TP: 'Third party',
  DRAWN: 'Drawn on the phone', PHOTO: 'Photo of a paper sketch',
};

const label = (v: string | undefined): string => (v ? LABELS[v] ?? v : '');
const yesNo = (v: boolean | undefined): string => (v === undefined ? '' : v ? 'Yes' : 'No');
const s = (v: string | number | undefined | null): string => (v === undefined || v === null ? '' : String(v));
const joined = (...parts: string[]): string => parts.filter(Boolean).join(' · ');

const DATE = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
function day(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : DATE.format(d);
}

const withOther = (value: string | undefined, other: string | undefined): string =>
  value === 'OTHER' ? joined('Others', s(other)) : label(value);

function accidentBlock(f: Clear): Block {
  const a = f.accident ?? {};
  const gps = a.gps ? `${a.gps.lat.toFixed(6)}, ${a.gps.lng.toFixed(6)}` : '';
  return {
    title: 'Accident',
    rows: [
      ['Date and time of accident', a.occurredAt ? `${formatStamp(a.occurredAt)} SGT` : ''],
      ['Country / state of loss', joined(s(a.country), s(a.state))],
      ['Accident location', s(a.location)],
      ['GPS', gps],
      ['Vehicle number', s(a.vehicleNo)],
    ],
  };
}

function insuredBlock(f: Clear): Block {
  const i = f.insured ?? {};
  return {
    title: 'Information of insured',
    rows: [
      ['Name of registered owner', s(i.registeredOwner)],
      ['Company ROC / NRIC of owner', s(i.roc)],
      ['Email', s(i.email)],
      ['Telephone / fax', s(i.phone)],
      ['Vehicle model / make', s(i.makeModel)],
      ['Are you claiming?', joined(label(i.claiming), i.workshopName ? `Workshop: ${i.workshopName}` : '')],
      ['Insurance company', s(i.insurer)],
      ['Type of coverage', label(i.coverage)],
      ['Policy number', s(i.policyNo)],
    ],
  };
}

function driverBlock(f: Clear): Block {
  const d = f.driver ?? {};
  const other = d.otherVehicle ? joined(`Vehicle ${s(d.otherVehicle.plate)}`, d.otherVehicle.insurer ? `Insurer ${d.otherVehicle.insurer}` : '') : '';
  return {
    title: 'Information of driver',
    rows: [
      ['Name of driver', s(d.name)],
      ['NRIC of driver', s(d.nric)],
      ['Date of birth', day(d.dob)],
      ['Occupation', joined(label(d.occupation?.kind), s(d.occupation?.title))],
      ['Date of driving pass', day(d.licenceDate)],
      ['Gender', label(d.gender)],
      ['Mobile number', s(d.mobile)],
      ['Office number', s(d.officePhone)],
      ['Address', s(d.address)],
      ['Email address', s(d.email)],
      ['Relationship of driver with insured', s(d.relationshipToInsured)],
      ['Do you own other vehicle?', joined(yesNo(d.ownsOtherVehicle), other)],
    ],
  };
}

function conditionsBlock(f: Clear): Block {
  const c = f.conditions ?? {};
  const passengers = c.passengers ?? [];
  return {
    title: 'Information of accident',
    rows: [
      ['Weather conditions', withOther(c.weather, c.weatherOther)],
      ['Road surface', withOther(c.roadSurface, c.roadSurfaceOther)],
      ['Any injury', joined(yesNo(c.injury), c.injury ? `Injured conveyed by ambulance: ${yesNo(c.ambulanceCalled)}` : '')],
      ['Any foreign vehicle involved?', joined(yesNo(c.foreignVehicle), s(c.foreignVehiclePlate))],
      ['Is accident captured by video?', joined(yesNo(c.videoAvailable), s(c.videoLink))],
      ['Accident report at which police station?', joined(yesNo(c.policeReport), s(c.policeStation), c.policeReportNo ? `Report ${c.policeReportNo}` : '')],
      ['Was notice of intended prosecution given?', yesNo(c.noticeOfIntendedProsecution)],
      ['Approached by unknown person(s) soliciting / offering accident claims assistance', yesNo(c.approachedByTouts)],
      ['No. of vehicles involved in accident', s(c.vehiclesInvolved)],
      ['No. of passengers in car (excluding driver)', c.passengers ? String(passengers.length) : ''],
      ...passengers.map((p, i): Row => [`Passenger ${i + 1}`, joined(s(p.name), label(p.gender), s(p.nric), s(p.contact))]),
    ],
  };
}

function thirdPartyBlock(t: ThirdParty, index: number): Block {
  return {
    title: `Details of third party (${index + 1})`,
    rows: [
      ['Vehicle number', s(t.plate)],
      ['Vehicle make / model', s(t.vehicleMakeModel)],
      ['Name of driver', s(t.driverName)],
      ['NRIC of driver', s(t.driverNric)],
      ['Address of driver', s(t.address)],
      ['Contact number', s(t.contact)],
      ['Insurer', s(t.insurer)],
      ['Other info', s(t.other)],
    ],
  };
}

function injuredBlock(p: Person, index: number): Block {
  return {
    title: `Details of injured person (${index + 1})`,
    rows: [
      ['Name', s(p.name)],
      ['NRIC', s(p.nric)],
      ['Injury sustained', s(p.injury)],
      ['Injured in which vehicle?', s(p.vehicle)],
      ['Sent to hospital by ambulance?', joined(yesNo(p.ambulance), s(p.hospital))],
      ['Contact number', s(p.contact)],
    ],
  };
}

function checklistBlock(f: Clear, counts: LayoutInput['attachmentCounts']): Block {
  const c = f.checklist ?? {};
  const files = (n: number | undefined) => (n ? `${n} file${n === 1 ? '' : 's'} attached` : '');
  return {
    title: 'Checklist',
    rows: [
      ['Photos provided / taken by workshop', joined(yesNo(c.photosByWorkshop), files(counts.PHOTO))],
      ['IC / DL photocopy', joined(yesNo(c.icDlCopy), files(counts.IC_DL))],
      ['Company stamp needed?', joined(yesNo(c.companyStampNeeded), files(counts.COMPANY_STAMP))],
      ['Insurance cert', joined(yesNo(c.insuranceCert), files(counts.INSURANCE_CERT))],
      ['Police report', files(counts.POLICE_REPORT)],
      ['Other remarks', joined(s(c.remarks), files(counts.OTHER))],
    ],
  };
}

function partyBlocks(f: Clear): Block[] {
  const tps = (f.parties?.thirdParties ?? []).map(thirdPartyBlock);
  const injured = (f.parties?.injured ?? []).map(injuredBlock);
  const notes: Block[] = f.parties?.notes ? [{ title: 'Additional third parties / passengers', rows: [['Notes', f.parties.notes]] }] : [];
  return [...tps, ...injured, ...notes];
}

function signatureSlots(env: SignatureEnvelope | null): SignatureSlot[] {
  const find = (role: string) => env?.entries.find((e) => e.role === role);
  const slot = (title: string, role: string): SignatureSlot => {
    const e = find(role);
    return { label: title, url: e?.url ?? null, name: e?.name ?? '', signedAt: e ? formatStamp(e.signedAt) : '' };
  };
  return [
    slot("Policyholder's signature", 'POLICYHOLDER'),
    slot("Actual driver's signature (if driver is not the policyholder)", 'DRIVER'),
    slot('Witnessed by reporting centre personnel', 'WITNESS'),
  ];
}

export function buildSasLayout(input: LayoutInput): SasPdfLayout {
  const { form } = input;
  const ref = input.incidentNo ?? 'Accident statement';
  return {
    title: 'SINGAPORE ACCIDENT STATEMENT',
    ref,
    subline: `${input.signedAt ? `Signed ${formatStamp(input.signedAt.toISOString())} SGT` : 'Draft — not signed'}${input.variant === 'MASKED' ? ' · NRICs masked' : ''}`,
    identity: [s(input.vehicleNo ?? form.accident?.vehicleNo), form.accident?.occurredAt ? formatStamp(form.accident.occurredAt) : '', s(form.driver?.name)].filter(Boolean),
    blocks: [
      accidentBlock(form), insuredBlock(form), driverBlock(form), conditionsBlock(form),
      ...partyBlocks(form), checklistBlock(form, input.attachmentCounts),
    ],
    circumstances: s(form.sketch?.circumstances),
    signatures: signatureSlots(input.signatures),
    integrity: input.signatures ? `Statement ${input.reportId} · form SHA-256 ${input.signatures.formSha256}` : `Statement ${input.reportId}`,
  };
}
