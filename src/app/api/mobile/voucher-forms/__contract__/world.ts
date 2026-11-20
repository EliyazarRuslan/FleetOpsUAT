// In-memory "database" behind condition.contract.test.ts: two CCRs, their
// vouchers / jobs / conditions. Foreign data carries marker strings
// (FOREIGN_SECRETS) that no answer to CCR A may ever contain.
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

export const C_OPEN = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const C_CLOSE = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const C_FOREIGN = '2a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const BASE_MARK = '3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const PDF_43 = '/uploads/voucher-forms/43/5c0f3b1e-2a4d-4e6f-8a9b-0c1d2e3f4a5b.pdf';

/** Strings that only exist on CCR B's side (voucher 77, job-b, the foreign baseline). */
export const FOREIGN_SECRETS = [
  'mu-b', 'Bala Foreign', 'foreign@cust.test', 'AG-FOREIGN-77', 'Foreign Hirer', '103.99',
] as const;

const USERS = {
  'tok-a': { id: 'mu-a', email: 'a@e2e.test', fullName: 'Ahmad', role: 'ccr' },
  'tok-b': { id: 'mu-b', email: 'b@e2e.test', fullName: 'Bala Foreign', role: 'ccr' },
} as Record<string, { id: string; email: string; fullName: string; role: string }>;

interface Voucher { owner: string; form: VehicleVoucherForm }
interface Cond { id: string; voucherId: number; sectionKey: string; vehicleNumber: string; locked: boolean; owner: string }

/** The Close leg's required answers — voucher 42 reaches its Close sign with the stage complete. */
const CLOSE_ANSWERS = Object.fromEntries(
  (getVoucherTemplate('rental-st-commercial').sections.find((x) => x.key === 'close')?.fields ?? [])
    .filter((f) => f.required)
    .map((f) => [`close.${f.key}`, f.kind === 'checkbox' ? true : 'Yes']),
);

const SIG = '/uploads/breakdown-photos/unlinked/mu-a/sig-0.png';
function form(id: number, over: Partial<VehicleVoucherForm>): VehicleVoucherForm {
  return {
    id, voucherNo: `VF-${String(id).padStart(6, '0')}`, voucherType: 'rental-st-commercial', status: 'DRAFT',
    jobId: null, vehicleNumber: 'SNB4821K', company: null, formData: {}, signatures: [], pdfUrl: null,
    createdByName: 'Ahmad', createdAt: '2026-10-21T01:00:00.000Z', updatedAt: null, signedAt: null, sectionLocks: {},
    ...over,
  };
}

function vouchers(): Map<number, Voucher> {
  const openSigned = [{ slotKey: 'open-hirer', name: 'Own Hirer', url: SIG, signedAt: '2026-10-21T01:00:00.000Z' }];
  return new Map<number, Voucher>([
    [42, { owner: 'mu-a', form: form(42, {
      jobId: 'job-a', formData: { 'details.hirer': 'Own Hirer', 'open.staff': 'Ahmad', ...CLOSE_ANSWERS }, signatures: openSigned,
      sectionLocks: { open: '2026-10-21T01:00:00.000Z' },
    }) }],
    [43, { owner: 'mu-a', form: form(43, { status: 'SIGNED', pdfUrl: PDF_43, signatures: openSigned }) }],
    [44, { owner: 'mu-a', form: form(44, { jobId: 'job-b' }) }],
    [45, { owner: 'mu-a', form: form(45, { status: 'VOID' }) }],
    [77, { owner: 'mu-b', form: form(77, {
      jobId: 'job-b', formData: { 'details.hirer': 'Foreign Hirer', 'details.agreementNo': 'AG-FOREIGN-77' },
      createdByName: 'Bala Foreign', sentTo: ['foreign@cust.test'],
    }) }],
  ]);
}

function conditions(): Map<string, Cond> {
  return new Map<string, Cond>([
    [C_OPEN, { id: C_OPEN, voucherId: 42, sectionKey: 'open', vehicleNumber: 'SNB4821K', locked: true, owner: 'mu-a' }],
    [C_CLOSE, { id: C_CLOSE, voucherId: 42, sectionKey: 'close', vehicleNumber: 'SNB4821K', locked: false, owner: 'mu-a' }],
    [C_FOREIGN, { id: C_FOREIGN, voucherId: 77, sectionKey: 'open', vehicleNumber: 'SNB4821K', locked: true, owner: 'mu-b' }],
  ]);
}

export const W = {
  flag: true,
  mailer: true,
  users: USERS,
  vouchers: vouchers(),
  conditions: conditions(),
  jobs: {
    'job-a': { vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: 'own@cust.test' },
    'job-b': { vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: 'foreign@cust.test' },
  } as Record<string, unknown>,
  jobOwners: { 'job-a': 'mu-a', 'job-b': 'mu-b' } as Record<string, string>,
  reset() {
    W.flag = true;
    W.mailer = true;
    W.vouchers = vouchers();
    W.conditions = conditions();
  },
};

/** The full store DTO (incl. original urls + inspector id) as the store returns it. */
export function conditionDto(c: Cond) {
  return {
    id: c.id, voucherId: c.voucherId, sectionKey: c.sectionKey, role: c.sectionKey === 'open' ? 'CHECK_OUT' : 'CHECK_IN',
    vehicleNumber: c.vehicleNumber, chassisNo: null, agreementNo: c.owner === 'mu-a' ? 'AG-OWN-1' : 'AG-FOREIGN-77',
    jobId: null, visitSeq: null, diagramType: 'VAN', odometerKm: 1500, energy: 'FUEL', fuelEighths: 5, batteryPct: null,
    cleanliness: null, remarks: '', gps: { status: 'DENIED', lat: null, lng: null, accuracyM: null },
    inspectorMobileUserId: c.owner, inspectorName: c.owner === 'mu-a' ? 'Ahmad' : 'Bala Foreign',
    capturedAt: '2026-10-21T01:00:00.000Z', baselineConditionId: null, lockedAt: c.locked ? '2026-10-21T01:00:00.000Z' : null,
    createdAt: null, updatedAt: null, marks: [],
    photos: [{
      id: `p-${c.id}`, markId: null, kind: 'WALKAROUND', angle: null,
      url: `/uploads/vehicle-condition/${c.id}/${c.owner}/p.jpg`,
      originalUrl: `/uploads/vehicle-condition/${c.id}/${c.owner}/p.orig.jpg`,
      takenAt: null, gpsLat: null, gpsLng: null, createdAt: null,
    }],
  };
}

/** A plate's latest locked CHECK_OUT from CCR B's voucher — as findBaseline returns it. */
export function foreignBaseline() {
  return {
    ...conditionDto(conditions().get(C_FOREIGN)!),
    gps: { status: 'OK', lat: 1.3, lng: 103.99, accuracyM: 5 },
    marks: [{
      id: BASE_MARK, view: 'LEFT', x: 0.5, y: 0.5, zone: 'Left door', damageType: 'DENT', severity: 'MINOR',
      note: '', status: 'NEW', baselineMarkId: null, createdAt: null,
    }],
  };
}
