// Vehicle condition vocabulary (spec 2026-10-21 §5). Values mirror the DB
// CHECK constraints in scripts/add-vehicle-condition.ts — change both together.

export const CONDITION_ROLES = ['CHECK_OUT', 'CHECK_IN', 'CHECKLIST'] as const;
export type ConditionRole = (typeof CONDITION_ROLES)[number];

export const DIAGRAM_TYPES = ['CAR', 'SUV_MPV', 'VAN', 'TRUCK_PICKUP', 'GENERIC'] as const;
export type DiagramType = (typeof DIAGRAM_TYPES)[number];

export const DIAGRAM_VIEWS = ['TOP', 'FRONT', 'REAR', 'LEFT', 'RIGHT', 'INTERIOR'] as const;
export type DiagramView = (typeof DIAGRAM_VIEWS)[number];

export const DAMAGE_TYPES = ['SCRATCH', 'DENT', 'CRACK', 'CHIP', 'STAIN', 'TEAR', 'MISSING', 'OTHER'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const SEVERITIES = ['MINOR', 'MAJOR'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const MARK_STATUSES = ['NEW', 'PRE_EXISTING', 'RESOLVED'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

export const PHOTO_KINDS = ['MARK', 'WALKAROUND', 'DASHBOARD', 'OTHER'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

export const ENERGY_KINDS = ['FUEL', 'EV'] as const;
export type EnergyKind = (typeof ENERGY_KINDS)[number];

export const GPS_STATUSES = ['OK', 'DENIED', 'UNAVAILABLE'] as const;
export type GpsStatus = (typeof GPS_STATUSES)[number];

/** Which vehicle a voucher section's condition is about. */
export type ConditionVehicle = 'PRIMARY' | 'REPLACEMENT';

/** Template hook on a voucher section (src/lib/vehicleVouchers/types.ts). */
export interface SectionConditionSpec {
  role: ConditionRole;
  vehicle: ConditionVehicle;
  /** Section key in the same voucher whose condition is this one's baseline. */
  baselineFrom?: string;
  /**
   * A check-out that follows a check-in of the SAME vehicle on the same voucher
   * (exchange: the customer's car goes back out): the key of that earlier
   * section. Its marks are carried in as "already there", so the vehicle's
   * known damage is not drawn twice. Only that section, once signed — never
   * another voucher's record. No check-in comparison, notice or billing follows.
   */
  carryFrom?: string;
  /** Walk-around photo set on this leg: REQUIRED gates the sign, OFFERED shows it
   *  as optional. Absent → the role-based default (src/lib/damageBilling/walkaround.ts). */
  walkaround?: 'REQUIRED' | 'OFFERED';
}

/** A point on a diagram view, normalised to 0–1 (4 dp). */
export interface DiagramPoint {
  view: DiagramView;
  x: number;
  y: number;
}
