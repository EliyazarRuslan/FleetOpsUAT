import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import SectionHeader from './SectionHeader';

interface PhotosSectionProps {
  savedPhotoUrls: string[];
  photos: PickedPhoto[];
  onPhotosChange: (photos: PickedPhoto[]) => void;
  isCompleted: boolean;
  submitting: boolean;
  saving: boolean;
}

export default function PhotosSection({
  savedPhotoUrls,
  photos,
  onPhotosChange,
  isCompleted,
  submitting,
  saving,
}: PhotosSectionProps) {
  return (
    <>
      <SectionHeader title="Photos" />
      {savedPhotoUrls.length > 0 && (
        <div className="mb-3">
          <p className="mb-1.5 text-xs font-medium text-neutral-500">
            Saved photos · {savedPhotoUrls.length}
          </p>
          <div className="flex flex-wrap gap-2">
            {savedPhotoUrls.map((url, i) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="block size-16 overflow-hidden rounded-lg border border-neutral-200"
                aria-label={`Open saved photo ${i + 1}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo; fixed-size thumbnail */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail */}
                <img src={url} alt={`Saved attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        </div>
      )}
      {!isCompleted && (
        <MobilePhotoPicker
          label="Detailing Photos"
          value={photos}
          onChange={onPhotosChange}
          disabled={submitting || saving}
        />
      )}
      {isCompleted && savedPhotoUrls.length === 0 && (
        <p className="text-sm text-neutral-500">No photos attached.</p>
      )}
    </>
  );
}
