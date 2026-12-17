'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import type { AttachmentKind } from '@/lib/accidents/vocabulary';
import { acceptFor, videoLinkError } from './attachmentModel';

const PICKER = 'interactive inline-flex min-h-11 md:pointer-fine:min-h-8 cursor-pointer items-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-xs font-medium text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus';

/** "Upload file" picker for one checklist slot; uploads as soon as a file is chosen. */
export function SlotUploadButton({ kind, label, busy, onUpload }: { kind: AttachmentKind; label: string; busy: boolean; onUpload: (file: File) => void }) {
  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) onUpload(file);
  };
  return (
    <label aria-disabled={busy} className={`${PICKER} ${DISABLED_CONTROL} ${busy ? 'pointer-events-none' : ''}`}>
      <input type="file" className="sr-only" accept={acceptFor(kind)} onChange={onChange} disabled={busy} aria-label={`Upload a file to ${label}`} />
      <span aria-hidden>{busy ? 'Uploading…' : 'Upload file'}</span>
    </label>
  );
}

/** Inline "Add video link" form (https only). */
export function VideoLinkForm({ busy, onAdd }: { busy: boolean; onAdd: (url: string) => Promise<boolean> }) {
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = videoLinkError(value);
    setError(problem);
    if (!problem && (await onAdd(value.trim()))) setValue('');
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
      <div className="flex min-w-[14rem] flex-1 flex-col gap-1">
        <label htmlFor={id} className="label-th">Video link</label>
        <input
          id={id}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="dashboard-control h-8 w-full rounded-md border border-neutral-200 bg-surface-raised px-3 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
        />
      </div>
      <Button type="submit" variant="command" size="sm" loading={busy}>Add link</Button>
      {error && <p id={`${id}-error`} role="alert" className="w-full text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </form>
  );
}
