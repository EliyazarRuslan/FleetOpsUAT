'use client';

import { useState } from 'react';
import {
  CHECKLIST_CATEGORIES,
  EMPTY_CHECKLIST,
  type ChecklistCategory,
  type ChecklistPhotos,
} from '@/lib/detailingChecklist';
import { EMPTY_PICKED_CHECKLIST, type PickedChecklist } from './pickedChecklist';
import { uploadDetailingPhotos } from './uploadDetailingPhotos';

export type ChecklistUploads = Partial<Record<ChecklistCategory, string[]>>;

/**
 * Vehicle Checklist condition shots — pending picks per category plus the
 * already-uploaded URLs restored from the job card.
 */
export function useChecklistPhotos(target: { vehicleNumber: string; assignmentId: string }) {
  const [checklist, setChecklist] = useState<PickedChecklist>(EMPTY_PICKED_CHECKLIST);
  const [savedChecklist, setSavedChecklist] = useState<ChecklistPhotos>({ ...EMPTY_CHECKLIST });

  /** Upload the pending picks per category. Returns the uploaded URLs by
   *  category — empty when nothing was pending (or offline, where the picks
   *  are queued by the uploader instead). */
  async function uploadChecklistPhotos(token: string): Promise<ChecklistUploads> {
    const out: ChecklistUploads = {};
    const uploaded = await Promise.all(
      CHECKLIST_CATEGORIES.map(async (cat) => {
        if (checklist[cat].length === 0) return [cat, [] as string[]] as const;
        return [cat, await uploadDetailingPhotos(checklist[cat], token, target.vehicleNumber, target.assignmentId, cat)] as const;
      }),
    );
    for (const [cat, urls] of uploaded) {
      if (urls.length > 0) out[cat] = urls;
    }
    return out;
  }

  /** Fold freshly-uploaded URLs into the saved strip and clear the uploaded
   *  picks so a re-save doesn't duplicate uploads. */
  function commitChecklistUploads(uploaded: ChecklistUploads) {
    if (Object.keys(uploaded).length === 0) return;
    setSavedChecklist((prev) => {
      const next = { ...prev };
      for (const cat of CHECKLIST_CATEGORIES) {
        const urls = uploaded[cat];
        if (urls && urls.length > 0) next[cat] = [...new Set([...prev[cat], ...urls])];
      }
      return next;
    });
    setChecklist((prev) => {
      const next = { ...prev };
      for (const cat of CHECKLIST_CATEGORIES) {
        if (uploaded[cat] && uploaded[cat].length > 0) next[cat] = [];
      }
      return next;
    });
  }

  function pickChecklist(cat: ChecklistCategory, next: PickedChecklist[ChecklistCategory]) {
    setChecklist((prev) => ({ ...prev, [cat]: next }));
  }

  return {
    checklist,
    savedChecklist,
    setSavedChecklist,
    pickChecklist,
    uploadChecklistPhotos,
    commitChecklistUploads,
  };
}
