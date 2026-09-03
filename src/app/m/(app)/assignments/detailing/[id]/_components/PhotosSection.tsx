import { useState } from 'react';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import { MediaThumb } from '@/components/ui/MediaThumb';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import {
  CHECKLIST_CATEGORIES,
  CHECKLIST_LABELS,
  type ChecklistCategory,
  type ChecklistPhotos,
} from '@/lib/detailingChecklist';
import CollapsibleSection from './CollapsibleSection';

/** Locally-picked (not yet uploaded) checklist photos, per category. */
export type PickedChecklist = Record<ChecklistCategory, PickedPhoto[]>;

/** Photos from one earlier workshop visit, shown read-only. */
export interface VisitPhotoGroup {
  /** e.g. "CITY TYRE AUTO (SM) · Change Of Tyre" */
  label: string;
  ccr: string | null;
  photos: string[];
}

interface PhotosSectionProps {
  /** Read-only photo groups from earlier visits on this job. */
  previousVisits: VisitPhotoGroup[];
  /** Already-uploaded photos belonging to the CURRENT visit (or the whole
   *  job for legacy jobs without workshop pairs). */
  savedPhotoUrls: string[];
  photos: PickedPhoto[];
  onPhotosChange: (photos: PickedPhoto[]) => void;
  /** Already-uploaded Vehicle Checklist photos, by category. */
  savedChecklist: ChecklistPhotos;
  /** Locally-picked (pending upload) Vehicle Checklist photos, by category. */
  checklist: PickedChecklist;
  onChecklistChange: (category: ChecklistCategory, photos: PickedPhoto[]) => void;
  /** This CCR is finished here (job completed, or their own visits all done)
   *  — the picker goes away; already-captured photos stay viewable. */
  locked: boolean;
  submitting: boolean;
  saving: boolean;
  /** Detach an already-uploaded photo/video (wrong file). Rejects with a
   *  message on failure. Absent = read-only thumbnails. */
  onRemoveSaved?: (url: string) => Promise<void>;
}

export default function PhotosSection({
  previousVisits,
  savedPhotoUrls,
  photos,
  onPhotosChange,
  savedChecklist,
  checklist,
  onChecklistChange,
  locked,
  submitting,
  saving,
  onRemoveSaved,
}: PhotosSectionProps) {
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const canRemove = !locked && !!onRemoveSaved;
  const askRemove = canRemove ? (url: string) => { setRemoveError(''); setPendingRemove(url); } : undefined;

  async function confirmRemove() {
    if (!pendingRemove || !onRemoveSaved) return;
    setRemoving(true);
    try {
      await onRemoveSaved(pendingRemove);
      setPendingRemove(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Could not remove photo.');
      setPendingRemove(null);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <CollapsibleSection
      title="Photos"
      badge={
        !locked && (savedPhotoUrls.length > 0 || photos.length > 0) ? (
          <span className="rounded-sm px-1 text-3xs font-bold text-emerald-600">✓</span>
        ) : undefined
      }
    >
      {/* Earlier visits — read-only reference for the current CCR. */}
      {previousVisits.map((v) => (
        <div key={v.label} className="mb-3">
          <p className="mb-1.5 text-xs font-medium text-neutral-500">
            {v.label}
            {v.ccr ? ` — ${v.ccr}` : ''} · {v.photos.length}
          </p>
          <PhotoGrid urls={v.photos} labelPrefix={v.label} />
        </div>
      ))}

      {savedPhotoUrls.length > 0 && (
        <div className="mb-3">
          <p className="mb-1.5 text-xs font-medium text-neutral-500">
            {previousVisits.length > 0 ? 'This visit' : 'Saved photos'} · {savedPhotoUrls.length}
          </p>
          <PhotoGrid urls={savedPhotoUrls} labelPrefix="Saved" onRemove={askRemove} />
        </div>
      )}
      {removeError && <p className="mb-2 text-xs font-medium text-red-600">{removeError}</p>}

      {!locked && (
        <>
          <MobilePhotoPicker
            label="Detailing Photos"
            value={photos}
            onChange={onPhotosChange}
            disabled={submitting || saving}
          />
        </>
      )}

      {/* Vehicle Checklist — condition shots per slot (Front / Back / OBU). */}
      <div className="mt-4 border-t border-neutral-200 pt-3">
        <span className="label-section text-neutral-600">Vehicle Checklist</span>
        <div className="mt-2 space-y-3">
          {CHECKLIST_CATEGORIES.map((cat) => {
            const saved = savedChecklist[cat];
            return (
              <div key={cat}>
                {saved.length > 0 && (
                  <div className="mb-1.5">
                    <p className="mb-1.5 text-xs font-medium text-neutral-500">
                      {CHECKLIST_LABELS[cat]} — saved · {saved.length}
                    </p>
                    <PhotoGrid urls={saved} labelPrefix={CHECKLIST_LABELS[cat]} onRemove={askRemove} />
                  </div>
                )}
                {!locked && (
                  <MobilePhotoPicker
                    label={CHECKLIST_LABELS[cat]}
                    value={checklist[cat]}
                    onChange={(next) => onChecklistChange(cat, next)}
                    disabled={submitting || saving}
                  />
                )}
                {locked && saved.length === 0 && (
                  <p className="text-xs text-neutral-400">{CHECKLIST_LABELS[cat]} — none</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {locked && savedPhotoUrls.length === 0 && previousVisits.length === 0 && (
        <p className="text-sm text-neutral-500">No photos attached.</p>
      )}

      <ReasonDialog
        isOpen={pendingRemove !== null}
        title="Remove this photo?"
        confirmLabel="Remove"
        submitting={removing}
        onConfirm={() => void confirmRemove()}
        onClose={() => setPendingRemove(null)}
      />
    </CollapsibleSection>
  );
}

function PhotoGrid({
  urls,
  labelPrefix,
  onRemove,
}: {
  urls: string[];
  labelPrefix: string;
  onRemove?: (url: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <span key={url} className="relative block size-16">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="block size-16 overflow-hidden rounded-lg border border-neutral-200"
            aria-label={`Open ${labelPrefix} attachment ${i + 1}`}
          >
            <MediaThumb url={url} alt={`${labelPrefix} attachment ${i + 1}`} />
          </a>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(url)}
              aria-label={`Remove ${labelPrefix} attachment ${i + 1}`}
              // 44px hit area; the visible dot stays small via the inner span.
              className="absolute -right-3 -top-3 flex size-11 items-center justify-center text-white"
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-black/70 shadow">
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </span>
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
