/**
 * SAS (Singapore Accident Statement, GIA vJun2022) form schema — spec
 * 2026-10-23 §4. One section per mobile step; the same schemas serve the web
 * office path. `sasDraftSchema` is the lenient autosave shape (any subset of
 * sections, any subset of fields); `sasSignSchema` is the strict shape a
 * statement must satisfy before the driver can sign it.
 *
 * Step 6 (photos & documents) is not form data: those are
 * fc_accident_attachments rows linked to the report.
 */
import { z } from 'zod';
import {
  type SasMode, httpsUrl, isoDate, isoDateTime, need, nricField, optional, personId, phone, plate, str, text, uploadUrl,
} from './sasFields';
import { CLAIMING, COVERAGES } from './vocabulary';

export const SAS_SECTIONS = ['accident', 'driver', 'conditions', 'parties', 'sketch', 'checklist', 'declaration', 'insured'] as const;
export type SasSection = (typeof SAS_SECTIONS)[number];

export const WEATHER = ['CLEAR', 'CLOUDY', 'RAINY', 'HEAVY_RAIN', 'OTHER'] as const;
export const ROAD_SURFACES = ['DRY', 'WET', 'OILY', 'GRAVEL', 'OTHER'] as const;
export const GENDERS = ['MALE', 'FEMALE'] as const;
export const OCCUPATION_KINDS = ['INDOOR', 'OUTDOOR'] as const;
export const SKETCH_MODES = ['DRAWN', 'PHOTO'] as const;
const MAX_PEOPLE = 20;
const MAX_THIRD_PARTIES = 10;

/** Step 1 — Accident. */
const accident = <M extends SasMode>(m: M) => z.strictObject({
  occurredAt: need(m, isoDateTime),
  country: str(m, text(60)),
  state: optional(text(60)),
  location: str(m, text(300)),
  gps: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().int().min(0).max(100_000).optional(),
  }).optional(),
  vehicleNo: need(m, plate),
});

/** Step 2 — Driver. */
const driver = <M extends SasMode>(m: M) => z.strictObject({
  name: str(m, text(200)),
  nric: nricField(m, true),
  dob: str(m, isoDate),
  occupation: need(m, z.strictObject({ kind: need(m, z.enum(OCCUPATION_KINDS)), title: str(m, text(100)) })),
  licenceDate: str(m, isoDate),
  gender: need(m, z.enum(GENDERS)),
  mobile: str(m, phone),
  officePhone: optional(phone),
  address: str(m, text(300)),
  email: optional(z.email().max(255)),
  relationshipToInsured: str(m, text(100)),
  ownsOtherVehicle: need(m, z.boolean()),
  otherVehicle: z.strictObject({ plate: str(m, plate), insurer: optional(text(200)) }).optional(),
});

/** Passenger / injured person (repeating). `vehicle` + `ambulance` are the injured-person rows of page 2. */
const person = <M extends SasMode>(m: M) => z.strictObject({
  id: personId,
  name: str(m, text(200)),
  nric: nricField(m, false),
  gender: z.enum(GENDERS).optional(),
  contact: optional(phone),
  address: optional(text(300)),
  injury: optional(text(500)),
  vehicle: optional(text(20)),
  ambulance: z.boolean().optional(),
  hospital: optional(text(200)),
});

/** Step 3 — Conditions. */
const conditions = <M extends SasMode>(m: M) => z.strictObject({
  weather: need(m, z.enum(WEATHER)),
  weatherOther: optional(text(100)),
  roadSurface: need(m, z.enum(ROAD_SURFACES)),
  roadSurfaceOther: optional(text(100)),
  injury: need(m, z.boolean()),
  ambulanceCalled: z.boolean().optional(),
  foreignVehicle: need(m, z.boolean()),
  foreignVehiclePlate: optional(text(20)),
  videoAvailable: need(m, z.boolean()),
  videoLink: optional(httpsUrl),
  policeReport: need(m, z.boolean()),
  policeStation: optional(text(200)),
  policeReportNo: optional(text(60)),
  noticeOfIntendedProsecution: need(m, z.boolean()),
  approachedByTouts: need(m, z.boolean()),
  vehiclesInvolved: need(m, z.number().int().min(1).max(20)),
  passengers: z.array(person(m)).max(MAX_PEOPLE).optional(),
});

/** Step 4 — Third parties (repeating) and injured persons (repeating). */
const thirdParty = <M extends SasMode>(m: M) => z.strictObject({
  id: personId,
  plate: str(m, text(20)),
  vehicleMakeModel: optional(text(100)),
  driverName: str(m, text(200)),
  driverNric: nricField(m, false),
  address: optional(text(300)),
  contact: optional(phone),
  insurer: optional(text(200)),
  other: optional(text(500)),
});

const parties = <M extends SasMode>(m: M) => z.strictObject({
  thirdParties: z.array(thirdParty(m)).max(MAX_THIRD_PARTIES).optional(),
  injured: z.array(person(m)).max(MAX_PEOPLE).optional(),
  /** The paper's overflow box ("if there is not enough space …"). */
  notes: optional(text(2000)),
});

/** Step 5 — Sketch (finger-drawn or a photo of a paper sketch) & story. */
const sketch = <M extends SasMode>(m: M) => z.strictObject({
  mode: need(m, z.enum(SKETCH_MODES)),
  url: str(m, uploadUrl),
  circumstances: str(m, text(4000)),
});

/** Page-2 checklist ("have you done these yet?"); the files themselves are attachments. */
const checklist = z.strictObject({
  photosByWorkshop: z.boolean().optional(),
  icDlCopy: z.boolean().optional(),
  companyStampNeeded: z.boolean().optional(),
  insuranceCert: z.boolean().optional(),
  remarks: optional(text(1000)),
});

/** Step 7 — PDPA notice + declaration acknowledged, witnessed by the CCR. */
const declaration = <M extends SasMode>(m: M) => z.strictObject({
  pdpaAcknowledged: m === 'sign' ? z.literal(true) : z.boolean().optional(),
  declarationAccepted: m === 'sign' ? z.literal(true) : z.boolean().optional(),
  witnessedBy: str(m, text(200)),
});

/** Insured block — prefilled by the office, read-only on mobile, never required to sign. */
const insured = z.strictObject({
  registeredOwner: optional(text(200)),
  roc: optional(text(30)),
  email: optional(z.email().max(255)),
  phone: optional(phone),
  makeModel: optional(text(100)),
  claiming: z.enum(CLAIMING).optional(),
  /** "If claim third party at other workshop, state workshop name". */
  workshopName: optional(text(200)),
  insurer: optional(text(200)),
  coverage: z.enum(COVERAGES).optional(),
  policyNo: optional(text(100)),
});

function form<M extends SasMode>(m: M) {
  return z.strictObject({
    accident: need(m, accident(m)),
    driver: need(m, driver(m)),
    conditions: need(m, conditions(m)),
    parties: need(m, parties(m)),
    sketch: need(m, sketch(m)),
    checklist: checklist.optional(),
    declaration: need(m, declaration(m)),
    insured: insured.optional(),
  });
}

export const sasDraftSchema = form('draft');
export type SasDraft = z.infer<typeof sasDraftSchema>;

type Issue = { path: (string | number)[]; message: string };

/** Cross-field rules of the paper form ("if yes, state …"). */
export function signRuleIssues(f: z.infer<ReturnType<typeof form<'sign'>>>): Issue[] {
  const c = f.conditions;
  const issues: Issue[] = [];
  const check = (ok: unknown, path: (string | number)[], message: string) => { if (!ok) issues.push({ path, message }); };
  check(c.weather !== 'OTHER' || c.weatherOther, ['conditions', 'weatherOther'], 'Describe the weather');
  check(c.roadSurface !== 'OTHER' || c.roadSurfaceOther, ['conditions', 'roadSurfaceOther'], 'Describe the road surface');
  check(!c.injury || c.ambulanceCalled !== undefined, ['conditions', 'ambulanceCalled'], 'Was an ambulance called?');
  check(!c.foreignVehicle || c.foreignVehiclePlate, ['conditions', 'foreignVehiclePlate'], 'Enter the foreign vehicle plate');
  check(!c.videoAvailable || c.videoLink, ['conditions', 'videoLink'], 'Add the video link');
  check(!c.policeReport || c.policeStation, ['conditions', 'policeStation'], 'Enter the police station');
  check(!f.driver.ownsOtherVehicle || f.driver.otherVehicle, ['driver', 'otherVehicle'], 'Enter the other vehicle');
  check(c.vehiclesInvolved < 2 || (f.parties.thirdParties?.length ?? 0) > 0, ['parties', 'thirdParties'], 'Add the third party');
  return issues;
}

export const sasSignSchema = form('sign').superRefine((f, ctx) => {
  for (const issue of signRuleIssues(f)) ctx.addIssue({ code: 'custom', ...issue });
});
export type SasForm = z.infer<typeof sasSignSchema>;

const signatureRef = z.strictObject({ url: uploadUrl, sha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid hash') });

/** Signing payload: driver (required), policyholder (optional), witnessing CCR. */
export const signReportSchema = z.strictObject({
  driver: signatureRef,
  policyholder: signatureRef.optional(),
  witness: z.strictObject({ name: text(200) }),
});
export type SignReportInput = z.infer<typeof signReportSchema>;
