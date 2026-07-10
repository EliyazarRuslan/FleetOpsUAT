'use client';

import { useCallback, useState, type RefObject } from 'react';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { ACCEPT } from './uploadShared';

/* ----------------------------------------------------------------------------
 * UploadDropzone — step 1 of the data-load upload wizards: the drag & drop /
 * file-picker surface plus its "reading…" loading state. Owns its own
 * `dragging` hover flag (pure presentation); the parent owns the file input
 * ref so it can clear the value on reset.
 * -------------------------------------------------------------------------- */

interface UploadDropzoneProps {
  /** True while the picked file is being POSTed to /preview. */
  previewing: boolean;
  /** Name of the file currently being read, shown in the loading state. */
  fileName?: string;
  /** Copy shown under the heading in the idle state. */
  idleSubtitle: string;
  /** Copy shown under the heading while previewing. */
  previewingSubtitle: string;
  /** Accessible label for the hidden file input. */
  inputAriaLabel: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onFileChosen: (files: FileList | null) => void;
}

export default function UploadDropzone({
  previewing,
  fileName,
  idleSubtitle,
  previewingSubtitle,
  inputAriaLabel,
  inputRef,
  onFileChosen,
}: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false);

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      onFileChosen(e.dataTransfer.files);
    },
    [onFileChosen],
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!previewing) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={previewing ? undefined : onDrop}
      className={cn(
        'card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center transition-colors border-2 border-dashed',
        dragging ? 'border-[var(--color-primary)] bg-[#FDF3E1]' : 'border-neutral-300 bg-neutral-50',
      )}
    >
      <div className="flex size-12 items-center justify-center rounded-xl bg-neutral-100">
        {previewing ? (
          <svg className="size-6 animate-spin text-[var(--color-primary-dark)]" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        ) : (
          <svg className="size-6 text-charcoal" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M7.5 8.25L12 3.75m0 0l4.5 4.5M12 3.75v12.75" />
          </svg>
        )}
      </div>
      {previewing ? (
        <div>
          <p className="text-sm font-semibold text-charcoal">Reading {fileName ?? 'workbook'}…</p>
          <p className="text-xs text-neutral-500 mt-0.5">{previewingSubtitle}</p>
        </div>
      ) : (
        <>
          <div>
            <p className="text-sm font-semibold text-charcoal">Drag &amp; drop your spreadsheet here</p>
            <p className="text-xs text-neutral-500 mt-0.5">{idleSubtitle}</p>
          </div>
          <Button type="button" variant="primary" size="sm" onClick={() => inputRef.current?.click()}>
            Choose file
          </Button>
        </>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        onChange={(e) => onFileChosen(e.target.files)}
        className="sr-only"
        aria-label={inputAriaLabel}
        disabled={previewing}
      />
    </div>
  );
}
