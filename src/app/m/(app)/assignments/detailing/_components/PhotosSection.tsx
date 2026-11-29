import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import { MediaThumb } from '@/components/ui/MediaThumb';
import CaptureChecklist from '@/components/mobile/kit/CaptureChecklist';
import EvidenceWord from '@/components/mobile/kit/EvidenceWord';
import JobEvidenceStatus from '@/components/mobile/kit/JobEvidenceStatus';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { CHECKLIST_LABELS, type ChecklistCategory, type ChecklistPhotos } from '@/lib/detailingChecklist';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import type { PickedChecklist } from '../_lib/pickedChecklist';
import { useRemoveConfirm } from '../_lib/useRemoveConfirm';
import { captureCategories, captureAnchor, filledConditionSlots, type CaptureContext } from '../_lib/captureCategories';

export type { PickedChecklist } from '../_lib/pickedChecklist';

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
  /** Job hands over a replacement vehicle — show its own photo group. */
  hasReplacement: boolean;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
  /** Vehicle + visit kept in view while capturing, and the job the queue is matched on. */
  context?: CaptureContext;
}

const PENDING_HINT = 'Sent when you save or submit.';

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
  hasReplacement,
  view,
  context,
}: PhotosSectionProps) {
  const remove = useRemoveConfirm(onRemoveSaved, !locked);
  const askRemove = remove.ask;
  const removeError = remove.error;
  const busy = submitting || saving;
  const showReplacement = hasReplacement || savedChecklist.replacement.length > 0;
  const categories = captureCategories({ savedPhotoUrls, photos, savedChecklist, checklist, showReplacement });
  const earlierSlots = filledConditionSlots(savedChecklist);

  return (
    <DetailingFormSection id="photos" view={view}>
      {context && <CaptureContextChip context={context} />}
      {!locked && <CaptureChecklist categories={categories} />}
      {context?.jobId && <JobEvidenceStatus matches={[{ field: 'jobId', value: context.jobId }]} />}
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

      {/* Customer's vehicle — the untagged visit photos. */}
      <div id={captureAnchor('visit')} className="scroll-mt-16">
        {savedPhotoUrls.length > 0 && (
          <div className="mb-3">
            <ReceivedHeader label={`Customer's Vehicle — ${previousVisits.length > 0 ? 'this visit' : 'saved'}`} count={savedPhotoUrls.length} />
            <PhotoGrid urls={savedPhotoUrls} labelPrefix="Customer's Vehicle" onRemove={askRemove} />
          </div>
        )}
        {removeError && <p className="mb-2 text-xs font-medium text-red-600">{removeError}</p>}

        {!locked && (
          <MobilePhotoPicker
            label="Customer's Vehicle"
            value={photos}
            onChange={onPhotosChange}
            disabled={busy}
            pendingHint={PENDING_HINT}
          />
        )}
      </div>

      {/* Replacement vehicle — tagged group, only when a replacement is in play. */}
      {showReplacement && (
        <div className="mt-4 border-t border-neutral-200 pt-3">
          <ChecklistSlot
            cat="replacement"
            saved={savedChecklist.replacement}
            picked={checklist.replacement}
            locked={locked}
            disabled={busy}
            onChange={(next) => onChecklistChange('replacement', next)}
            onRemove={askRemove}
          />
        </div>
      )}

      {/* Vehicle Checklist (Front / Back / Dashboard) is no longer captured.
          Slots filled on an earlier save stay viewable; nothing new is added. */}
      {earlierSlots.length > 0 && (
        <div className="mt-4 border-t border-neutral-200 pt-3">
          <span className="label-section text-neutral-600">Vehicle Checklist</span>
          <div className="mt-2 space-y-3">
            {earlierSlots.map((cat) => (
              <div key={cat} id={captureAnchor(cat)} className="scroll-mt-16">
                <ReceivedHeader label={CHECKLIST_LABELS[cat]} count={savedChecklist[cat].length} />
                <PhotoGrid urls={savedChecklist[cat]} labelPrefix={CHECKLIST_LABELS[cat]} onRemove={askRemove} />
              </div>
            ))}
          </div>
        </div>
      )}

      {locked && savedPhotoUrls.length === 0 && previousVisits.length === 0 && (
        <p className="text-sm text-neutral-500">No photos attached.</p>
      )}

      <ReasonDialog
        isOpen={remove.pending !== null}
        title="Remove this photo?"
        confirmLabel="Remove"
        submitting={remove.removing}
        onConfirm={() => void remove.confirm()}
        onClose={remove.cancel}
      />
    </DetailingFormSection>
  );
}

/** One tagged photo group: saved strip (removable) + picker while unlocked. */
function ChecklistSlot({
  cat,
  saved,
  picked,
  locked,
  disabled,
  onChange,
  onRemove,
}: {
  cat: ChecklistCategory;
  saved: string[];
  picked: PickedPhoto[];
  locked: boolean;
  disabled: boolean;
  onChange: (next: PickedPhoto[]) => void;
  onRemove?: (url: string) => void;
}) {
  const label = CHECKLIST_LABELS[cat];
  return (
    <div id={captureAnchor(cat)} className="scroll-mt-16">
      {saved.length > 0 && (
        <div className="mb-1.5">
          <ReceivedHeader label={label} count={saved.length} />
          <PhotoGrid urls={saved} labelPrefix={label} onRemove={onRemove} />
        </div>
      )}
      {!locked && (
        <MobilePhotoPicker label={label} value={picked} onChange={onChange} disabled={disabled} pendingHint={PENDING_HINT} />
      )}
      {locked && saved.length === 0 && <p className="text-xs text-neutral-400">{label} — none</p>}
    </div>
  );
}

/** Saved-group heading: the group name plus its "Received" count (icon + text). */
function ReceivedHeader({ label, count }: { label: string; count: number }) {
  return (
    <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-neutral-500">
      <span>{label}</span>
      <EvidenceWord word={EVIDENCE_STATUS.received} count={count} />
    </p>
  );
}

/** Compact plate + visit, pinned while scrolling the capture area. */
function CaptureContextChip({ context }: { context: CaptureContext }) {
  return (
    <p className="sticky top-0 z-10 -mx-1 mb-3 flex items-center gap-2 rounded-mobile-control border border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)] px-3 py-1.5">
      <span className="font-bold tabular-nums text-charcoal">{context.plate || '—'}</span>
      {context.visitLabel && <span className="text-mobile-label text-neutral-600">· {context.visitLabel}</span>}
    </p>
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
