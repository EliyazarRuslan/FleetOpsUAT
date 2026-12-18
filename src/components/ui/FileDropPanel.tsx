'use client';

import { useId, useRef, useState, type DragEvent } from 'react';
import { FOCUS_RING } from './controlStates';

export interface FileDropPanelProps {
  /** Same syntax as the input's `accept`: MIME types, `type/*` or `.ext`, comma separated. */
  accept: string;
  multiple?: boolean;
  /** Most files passed on from one drop or Browse. */
  maxFiles?: number;
  title: string;
  hint?: string;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  /** Files left out for their type or past `maxFiles`; the panel also says so on screen. */
  onReject?: (files: File[]) => void;
}

/** True when `file` matches one of the `accept` tokens (an empty accept takes everything). */
export function acceptsFile(file: File, accept: string): boolean {
  const tokens = accept.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) return true;
  const type = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  return tokens.some(token => {
    if (token.startsWith('.')) return name.endsWith(token);
    if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1));
    return type === token;
  });
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
const plural = (n: number) => `${n} file${n === 1 ? '' : 's'}`;
type Notice = { id: number; text: string };

/**
 * Drop area with a Browse button. Files dragged from the desktop or picked in
 * the dialog are filtered by `accept` and handed to `onFiles`; the panel keeps
 * no list of its own.
 */
export default function FileDropPanel({
  accept, multiple = true, maxFiles, title, hint, disabled = false, onFiles, onReject,
}: FileDropPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Entering a child fires dragenter before the parent's dragleave, so count.
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  // Keyed so the same message twice in a row is announced again.
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);
  const showDrag = dragging && !disabled;
  const hintId = useId();

  function deliver(list: FileList | null | undefined) {
    const all = Array.from(list ?? []);
    if (all.length === 0) return;
    const supported = all.map(f => acceptsFile(f, accept));
    const accepted = all.filter((_, i) => supported[i]);
    const cap = multiple ? (maxFiles ?? accepted.length) : 1;
    const kept = accepted.slice(0, cap);
    // By position, so the same File twice in one list is still reported correctly.
    let seen = 0;
    const rejected = all.filter((_, i) => !supported[i] || seen++ >= cap);
    const wrongType = all.length - accepted.length;
    const overCap = accepted.length - kept.length;
    const reasons = [
      wrongType > 0 ? `${wrongType} unsupported` : '',
      overCap > 0 ? `${overCap} over the ${plural(cap)} limit` : '',
    ].filter(Boolean);
    noticeId.current += 1;
    setNotice(reasons.length > 0 ? { id: noticeId.current, text: `Skipped ${plural(rejected.length)}: ${reasons.join(', ')}.` } : null);
    if (rejected.length > 0) onReject?.(rejected);
    if (kept.length > 0) onFiles(kept);
  }

  function reset() {
    depth.current = 0;
    setDragging(false);
  }

  function onDragEnter(e: DragEvent) {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    setDragging(true);
  }

  function onDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    // Always claim the drag: without this a drop while disabled opens the file in the tab.
    e.preventDefault();
    e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
  }

  function onDragLeave() {
    if (depth.current === 0) return;
    depth.current -= 1;
    if (depth.current === 0) setDragging(false);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    reset();
    if (!disabled) deliver(e.dataTransfer?.files);
  }

  return (
    <div
      data-drag={showDrag ? 'true' : 'false'}
      data-disabled={disabled ? 'true' : 'false'}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-[var(--color-control-border)] bg-surface-raised px-4 py-6 text-center transition-colors data-[drag=true]:border-[var(--color-primary)] data-[drag=true]:bg-[var(--color-primary-50)] data-[disabled=true]:cursor-not-allowed"
    >
      <svg className="size-7 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
      </svg>
      <p className="text-sm font-medium text-ink">{showDrag ? 'Drop to add' : title}</p>
      {hint && <p id={hintId} className="text-xs text-neutral-600">{hint}</p>}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={e => {
          deliver(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
        onClick={() => inputRef.current?.click()}
        className={`interactive dashboard-touch inline-flex h-8 items-center rounded-md border border-[var(--color-control-border)] bg-surface px-3 text-sm font-medium text-ink hover:border-ink ${FOCUS_RING}`}
      >
        Browse files
      </button>
      <p role="status" className="min-h-4 text-xs font-medium text-[var(--status-warning-fg)]">
        {notice && <span key={notice.id}>{notice.text}</span>}
      </p>
    </div>
  );
}
