// Pre-open "extra item" photos (spec 2026-11-02 §3). Pure, client-safe.
//
// One optional photo per free-text action item, stored on the bodywork
// CHECKLIST condition as fc_vehicle_condition_photos kind=OTHER,
// angle=ITEM-<n> (n = the template's item1..item5). Derivation links an
// item's photo by that angle (src/lib/preopen/derive.ts).
import { deterministicPhotoId } from '@/lib/damageBilling/walkaround';

const ANGLE_PREFIX = 'ITEM-';
const ANGLE_RE = /^ITEM-(\d+)$/;

/** The stored angle for item `n`: `ITEM-3`. */
export function actionItemAngle(n: number): string {
  return `${ANGLE_PREFIX}${n}`;
}

/** The item number an angle names, or null when it is not an action-item angle. */
export function actionItemNumber(angle: string | null | undefined): number | null {
  const m = ANGLE_RE.exec(angle ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * The clientPhotoId for item `n` of one condition: the same on every capture,
 * so a retake replaces the still-queued upload (queue ids are the photo id)
 * and an offline replay is idempotent. Shaped as a UUID v4.
 */
export function actionItemPhotoId(conditionId: string, n: number): string {
  return deterministicPhotoId(`action-item:${conditionId}:${n}`);
}
