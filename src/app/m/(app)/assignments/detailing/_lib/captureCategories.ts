import type { CaptureCategory } from '@/lib/mobile/capture';
import { CHECKLIST_LABELS, CONDITION_SLOTS, type ChecklistCategory, type ChecklistPhotos } from '@/lib/detailingChecklist';
import type { PickedChecklist } from './pickedChecklist';

/** Vehicle + visit shown while capturing; `jobId` matches this job's queued photos. */
export interface CaptureContext {
  plate: string;
  visitLabel: string | null;
  jobId: string;
}

export type CaptureAnchor = 'visit' | ChecklistCategory;

export function captureAnchor(id: CaptureAnchor): string {
  return `capture-${id}`;
}

interface CaptureInput {
  savedPhotoUrls: readonly string[];
  photos: readonly unknown[];
  savedChecklist: ChecklistPhotos;
  checklist: PickedChecklist;
  showReplacement: boolean;
}

/**
 * The Front / Back / Dashboard slots that already hold photos. The form no
 * longer offers these slots; one filled before they were retired stays in
 * view so its photos can still be opened or removed.
 */
export function filledConditionSlots(saved: ChecklistPhotos): ChecklistCategory[] {
  return CONDITION_SLOTS.filter((cat) => saved[cat].length > 0);
}

/**
 * The detailing photo categories in on-screen order. None is required by
 * the form today (submit never blocks on a photo), so none can read
 * "Required — missing" — the checklist only shows what is taken and where it is.
 */
export function captureCategories(i: CaptureInput): CaptureCategory[] {
  const tagged = (cat: ChecklistCategory): CaptureCategory => ({
    anchorId: captureAnchor(cat),
    label: CHECKLIST_LABELS[cat],
    required: false,
    received: i.savedChecklist[cat].length,
    onPhone: i.checklist[cat].length,
  });
  return [
    {
      anchorId: captureAnchor('visit'),
      label: "Customer's Vehicle",
      required: false,
      received: i.savedPhotoUrls.length,
      onPhone: i.photos.length,
    },
    ...(i.showReplacement ? [tagged('replacement')] : []),
    ...filledConditionSlots(i.savedChecklist).map(tagged),
  ];
}
