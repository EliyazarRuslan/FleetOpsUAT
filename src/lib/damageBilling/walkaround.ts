// Walk-around photo set (spec 2026-10-26 §4). Pure, client-safe.
//
// Eight fixed shots stored as fc_vehicle_condition_photos kind=WALKAROUND,
// angle=<code> (NVARCHAR(30)). Required before the close-rental leg can be
// signed; optional on every other check-in and check-out (e.g. a SWOP). A
// template may ask for it on any leg with `walkaround` (the pre-open CHECKLIST).
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';

export const WALKAROUND_ANGLES = [
  { code: 'FRONT', label: 'Front' },
  { code: 'REAR', label: 'Rear' },
  { code: 'LEFT', label: 'Left side' },
  { code: 'RIGHT', label: 'Right side' },
  { code: 'DASHBOARD', label: 'Dashboard / odometer' },
  { code: 'FUEL_GAUGE', label: 'Fuel / EV gauge' },
  { code: 'INTERIOR', label: 'Interior cabin' },
  { code: 'BOOT', label: 'Boot / cargo' },
] as const;

export type WalkaroundAngle = (typeof WALKAROUND_ANGLES)[number]['code'];

const LABELS: ReadonlyMap<string, string> = new Map(WALKAROUND_ANGLES.map((a) => [a.code, a.label]));

export function isWalkaroundAngle(value: unknown): value is WalkaroundAngle {
  return typeof value === 'string' && LABELS.has(value);
}

/** Human label for an angle code; unknown codes are shown as stored. */
export function walkaroundAngleLabel(code: string | null | undefined): string {
  if (!code) return '';
  return LABELS.get(code) ?? code;
}

/** Angles (in capture order) with no WALKAROUND photo among `photos`. */
export function missingWalkaroundAngles(
  photos: ReadonlyArray<{ kind: string; angle?: string | null }>,
): WalkaroundAngle[] {
  const have = new Set(photos.filter((p) => p.kind === 'WALKAROUND' && p.angle).map((p) => p.angle));
  return WALKAROUND_ANGLES.filter((a) => !have.has(a.code)).map((a) => a.code);
}

/** "Front, Rear and Boot / cargo" — for gate and error copy. */
export function walkaroundAngleList(codes: readonly string[]): string {
  const labels = codes.map(walkaroundAngleLabel);
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

/**
 * The set must be complete before this leg can be signed: a leg whose template
 * says `walkaround: 'REQUIRED'` (the pre-open bodywork CHECKLIST), or the
 * close-rental check-in only. Every other leg (a customer car arriving, the
 * exchange replacement return, every check-out) is offered the set but not
 * held by it.
 */
export const walkaroundRequired = (
  spec: Pick<SectionConditionSpec, 'role' | 'baselineFrom' | 'walkaround'>,
  sectionKey: string,
): boolean =>
  spec.walkaround === 'REQUIRED' || (spec.role === 'CHECK_IN' && Boolean(spec.baselineFrom) && sectionKey === 'close');

/** The set is shown (required or optional) on this leg. */
export const walkaroundOffered = (spec: Pick<SectionConditionSpec, 'role' | 'walkaround'>): boolean =>
  spec.walkaround !== undefined || spec.role === 'CHECK_IN' || spec.role === 'CHECK_OUT';

/** cyrb128 — four 32-bit lanes of a fast non-cryptographic string hash. */
function hash128(input: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < input.length; i++) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** A UUID-v4-shaped id derived from `seed`: the same seed always gives the same id. */
export function deterministicPhotoId(seed: string): string {
  const hex = hash128(seed).map((n) => n.toString(16).padStart(8, '0')).join('');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The clientPhotoId for one angle of one condition: the same on every
 * capture, so a retake replaces the queued upload (queue ids are the photo
 * id) and the server row (WALKAROUND replace-by-id), and an offline replay is
 * idempotent. Shaped as a UUID v4 (the photo schema requires one).
 */
export function walkaroundPhotoId(conditionId: string, angle: WalkaroundAngle): string {
  return deterministicPhotoId(`walkaround:${conditionId}:${angle}`);
}
