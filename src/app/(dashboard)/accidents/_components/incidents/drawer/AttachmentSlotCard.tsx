'use client';

import { useState } from 'react';
import PhotoLightbox from '@/components/ui/PhotoLightbox';
import AttachmentFileTile from './AttachmentFileTile';
import type { AttachmentSlot, SlotFile } from './attachmentModel';
import { SlotUploadButton, VideoLinkForm } from './SlotUploadControls';

interface AttachmentSlotCardProps {
  slot: AttachmentSlot;
  /** Null when the user may not add or remove files. */
  actions: {
    busyKey: string | null;
    upload: (file: File) => void;
    addLink: (url: string) => Promise<boolean>;
    remove: (file: SlotFile) => void;
  } | null;
}

function SlotHeader({ slot, actions }: AttachmentSlotCardProps) {
  const count = slot.files.length;
  const showUpload = actions && slot.kind !== 'VIDEO_LINK';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-charcoal">
        {slot.label}
        <span className="ml-1.5 font-normal text-neutral-500">{count > 0 ? `· ${count}` : '· none yet'}</span>
      </h4>
      {showUpload && <SlotUploadButton kind={slot.kind} label={slot.label} busy={actions.busyKey === `upload:${slot.kind}`} onUpload={actions.upload} />}
    </div>
  );
}

/** One SAS checklist slot: its files (thumbnails / links) and the slot's add control. */
export default function AttachmentSlotCard({ slot, actions }: AttachmentSlotCardProps) {
  const [enlarged, setEnlarged] = useState<number | null>(null);
  const images = slot.files.flatMap((f) => (f.view.kind === 'image' ? [f.view.href] : []));
  const enlargeFor = (file: SlotFile) => {
    const { view } = file;
    return view.kind === 'image' ? () => setEnlarged(images.indexOf(view.href)) : undefined;
  };
  const removable = (file: SlotFile) => (actions && !file.fromStatement ? () => actions.remove(file) : undefined);
  return (
    <section aria-label={slot.label} className="card space-y-3 p-4">
      <SlotHeader slot={slot} actions={actions} />
      {slot.files.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {slot.files.map((file) => (
            <AttachmentFileTile
              key={file.attachment.id}
              file={file}
              slotLabel={slot.label}
              onEnlarge={enlargeFor(file)}
              onRemove={removable(file)}
              removing={actions?.busyKey === `remove:${file.attachment.id}`}
            />
          ))}
        </ul>
      )}
      {actions && slot.kind === 'VIDEO_LINK' && <VideoLinkForm busy={actions.busyKey === 'link'} onAdd={actions.addLink} />}
      <PhotoLightbox photos={images} index={enlarged} onIndexChange={setEnlarged} onClose={() => setEnlarged(null)} label={slot.label} />
    </section>
  );
}
