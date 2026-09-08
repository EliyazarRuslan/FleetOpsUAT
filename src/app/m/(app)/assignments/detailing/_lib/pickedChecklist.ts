import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import type { ChecklistCategory } from '@/lib/detailingChecklist';

/** Locally-picked (not yet uploaded) tagged photos, per category. */
export type PickedChecklist = Record<ChecklistCategory, PickedPhoto[]>;

export const EMPTY_PICKED_CHECKLIST: PickedChecklist = { front: [], back: [], obu: [], replacement: [] };
