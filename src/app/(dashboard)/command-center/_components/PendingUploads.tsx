'use client';

import { FOCUS_RING } from '@/components/ui/controlStates';
import Button from '@/components/ui/Button';

export const isPdfFile = (file: File) => (file.type || '').toLowerCase() === 'application/pdf';

const SIGN_LABEL = 'Customer signs this on the CCR phone';

export type PickedFile = { id: string; file: File };

function sizeLabel(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PendingUploadsProps {
  files: readonly PickedFile[];
  /** Id of the PDF the customer signs, or null. */
  signId: string | null;
  /** Offer the signing tickbox on PDFs. */
  offerSigning: boolean;
  uploading: boolean;
  onRemove: (id: string) => void;
  onSignIdChange: (id: string | null) => void;
  onUpload: () => void;
  onCancel: () => void;
}

/** The files picked for upload, before they are sent. One PDF at most can be marked for signing. */
export default function PendingUploads({
  files, signId, offerSigning, uploading, onRemove, onSignIdChange, onUpload, onCancel,
}: PendingUploadsProps) {
  return (
    <div className="flex flex-col gap-2">
      {files.length > 0 && (
        <ul aria-label="Files to upload" className="flex flex-col divide-y divide-[var(--color-warm-border)]">
          {files.map(({ id, file }) => (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 flex-1 truncate text-sm text-ink" title={file.name}>{file.name}</span>
              <span className="text-xs tabular-nums text-neutral-600">{sizeLabel(file.size)}</span>
              <button
                type="button"
                onClick={() => onRemove(id)}
                disabled={uploading}
                aria-label={`Remove ${file.name}`}
                className={`interactive dashboard-touch inline-flex size-7 items-center justify-center rounded-md text-neutral-600 hover:text-ink ${FOCUS_RING}`}
              >
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
              {offerSigning && isPdfFile(file) && (
                <label className="flex basis-full items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={signId === id}
                    disabled={uploading}
                    onChange={e => onSignIdChange(e.target.checked ? id : null)}
                    className={`size-4 ${FOCUS_RING}`}
                  />
                  {SIGN_LABEL}
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="command" size="sm" onClick={onCancel} disabled={uploading}>Cancel</Button>
        <Button variant="primary" size="sm" onClick={onUpload} loading={uploading} disabled={uploading || files.length === 0}>
          {uploading ? 'Uploading…' : files.length > 1 ? `Upload ${files.length} files` : 'Upload'}
        </Button>
      </div>
    </div>
  );
}
