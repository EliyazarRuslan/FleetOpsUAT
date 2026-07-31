import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import CollapsibleSection from './CollapsibleSection';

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
  /** This CCR is finished here (job completed, or their own visits all done)
   *  — the picker goes away; already-captured photos stay viewable. */
  locked: boolean;
  submitting: boolean;
  saving: boolean;
}

export default function PhotosSection({
  previousVisits,
  savedPhotoUrls,
  photos,
  onPhotosChange,
  locked,
  submitting,
  saving,
}: PhotosSectionProps) {
  const requiredUnmet = !locked && savedPhotoUrls.length === 0 && photos.length === 0;
  return (
    <CollapsibleSection
      title="Photos"
      badge={
        !locked ? (
          <span
            className={`rounded-sm px-1 text-[10px] font-bold ${
              requiredUnmet ? 'text-red-600' : 'text-emerald-600'
            }`}
          >
            {requiredUnmet ? '* required' : '✓'}
          </span>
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
          <PhotoGrid urls={savedPhotoUrls} labelPrefix="Saved" />
        </div>
      )}

      {!locked && (
        <>
          <MobilePhotoPicker
            label="Detailing Photos"
            value={photos}
            onChange={onPhotosChange}
            disabled={submitting || saving}
          />
          {requiredUnmet && (
            <p className="mt-1.5 text-xs text-neutral-500">
              At least one photo is required before completing or submitting.
            </p>
          )}
        </>
      )}
      {locked && savedPhotoUrls.length === 0 && previousVisits.length === 0 && (
        <p className="text-sm text-neutral-500">No photos attached.</p>
      )}
    </CollapsibleSection>
  );
}

function PhotoGrid({ urls, labelPrefix }: { urls: string[]; labelPrefix: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="block size-16 overflow-hidden rounded-lg border border-neutral-200"
          aria-label={`Open ${labelPrefix} attachment ${i + 1}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo; fixed-size thumbnail */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail */}
          <img src={url} alt={`${labelPrefix} attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
        </a>
      ))}
    </div>
  );
}
