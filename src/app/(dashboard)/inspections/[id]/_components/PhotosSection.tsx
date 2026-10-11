'use client';

import PhotoCapture from '@/components/inspection/PhotoCapture';
import { PHOTO_SLOTS, type InspectionData } from './types';

// --- Section: Photos ---

export default function PhotosSection({
  data,
  isEditable,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  onRefresh: () => void;
}) {
  const photoMap = new Map(data.photos.map((p) => [p.photo_type, { url: `/api/files/${p.file_path}`, id: p.id }]));

  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-charcoal">Vehicle photos</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          {data.photos.length} of {PHOTO_SLOTS.length} photos captured
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {PHOTO_SLOTS.map((slot) => {
          const photo = photoMap.get(slot.type);
          return (
            <PhotoCapture
              key={slot.type}
              photoType={slot.type}
              label={slot.label}
              existingUrl={photo?.url}
              existingPhotoId={photo?.id}
              inspectionId={data.id}
              onUploaded={onRefresh}
              editable={isEditable}
            />
          );
        })}
      </div>
    </section>
  );
}
