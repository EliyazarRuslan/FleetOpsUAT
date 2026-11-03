import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import EvidenceWord from '@/components/mobile/kit/EvidenceWord';
import { CAPTURE_STATUS } from '@/lib/mobile/statusLanguage';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { isStalePhoto, photoTakenAtFrom } from '@/lib/vehicleReadings';

interface DashboardPhotoFieldProps {
  photo: PickedPhoto | null;
  onChange: (photo: PickedPhoto | null) => void;
  disabled?: boolean;
}

/**
 * One dashboard photo — camera or gallery (the picker offers both). The most
 * recent pick wins. A gallery photo more than 12 h old is warned about here
 * and flagged to the CCE; the check still saves.
 */
export default function DashboardPhotoField({ photo, onChange, disabled }: DashboardPhotoFieldProps) {
  const stale = photo != null && isStalePhoto(photoTakenAtFrom(photo.file.lastModified), new Date().toISOString());
  return (
    <div className="flex flex-col gap-2">
      <MobilePhotoPicker
        label="Odometer & gauge must be readable"
        value={photo ? [photo] : []}
        onChange={(photos) => onChange(photos.at(-1) ?? null)}
        allowVideo={false}
        disabled={disabled}
        pendingHint="Sent when you confirm."
      />
      {!photo && (
        <p className="m-0">
          <EvidenceWord word={CAPTURE_STATUS['required-missing']} />
        </p>
      )}
      {stale && (
        <p role="alert" className="rounded-md bg-[var(--color-warning)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--color-warning)]">
          This photo is more than 12 hours old — the CCE will see it flagged. Take a fresh one if you can.
        </p>
      )}
    </div>
  );
}
