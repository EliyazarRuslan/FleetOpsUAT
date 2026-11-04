'use client';

import Dialog from '@/components/ui/Dialog';
import { useDialogClose } from '@/components/ui/dialogClose';
import ErrorState from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import { useCheckDetail, type PreopenCheckDetail } from '../_lib/api';
import { PREOPEN_TITLE_ID, STATUS_LABEL, STATUS_TONE } from '../_lib/format';
import PreopenPanel from './PreopenPanel';

interface PreopenDrawerProps {
  id: string | null;
  onClose: () => void;
}

/** The X goes through the Dialog's guarded close, so unsaved edits ask first. */
function CloseButton({ onClose }: { onClose: () => void }) {
  const guardedClose = useDialogClose() ?? onClose;
  return (
    <button
      type="button"
      onClick={guardedClose}
      aria-label="Close"
      className="interactive shrink-0 rounded-md p-1 text-[var(--color-band-fg-muted)] hover:text-[var(--color-band-fg)]"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

function captionOf(v: PreopenCheckDetail): string {
  const by = v.submittedByName ? `Checked by ${v.submittedByName}` : null;
  const at = v.submittedAt ? fmtSgDateTime(v.submittedAt) : null;
  return [by, at].filter(Boolean).join(' · ');
}

/** Head band: ref, plate, who filed Stage 1 and when, status. */
function PreopenHeader({ view, onClose }: { view: PreopenCheckDetail | undefined; onClose: () => void }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-6 py-5 text-[var(--color-band-fg)]">
      <div className="min-w-0">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
          Pre-open check{view && <>{' · '}<span className="whitespace-nowrap">{view.ref}</span></>}
        </p>
        <h2 id={PREOPEN_TITLE_ID} className="mt-1 text-2xl font-semibold tabular-nums">{view?.vehicleNumber ?? 'Loading…'}</h2>
        {view && <p className="mt-1 text-sm text-[var(--color-band-fg-muted)]">{captionOf(view) || 'Not submitted yet'}</p>}
        {view && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StatusBadge tone={STATUS_TONE[view.status]} size="sm">{STATUS_LABEL[view.status]}</StatusBadge>
          </div>
        )}
      </div>
      <CloseButton onClose={onClose} />
    </header>
  );
}

function DrawerSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 p-6 lg:grid-cols-2" aria-hidden>
      <Skeleton className="h-72 w-full rounded-lg" />
      <Skeleton className="h-72 w-full rounded-lg" />
    </div>
  );
}

/**
 * One pre-open check (spec 2026-11-02 §5–§6). The body remounts on every new
 * rowVersion, so a write's fresh view resets any local form state below it.
 */
export default function PreopenDrawer({ id, onClose }: PreopenDrawerProps) {
  const { data, isLoading, isError, error, refetch } = useCheckDetail(id);
  const view = data && data.id === id ? data : undefined;

  return (
    <Dialog
      isOpen={id !== null}
      onClose={onClose}
      variant="drawer-right"
      size="full"
      ariaLabelledBy={PREOPEN_TITLE_ID}
      className="dashboard-theme bg-[var(--color-surface)]"
    >
      <PreopenHeader view={view} onClose={onClose} />
      <div className="flex-1 overflow-y-auto">
        {isLoading && <DrawerSkeleton />}
        {isError && <div className="p-6"><ErrorState what="this pre-open check" error={error} onRetry={refetch} /></div>}
        {view && <PreopenPanel key={view.rowVersion} view={view} />}
      </div>
    </Dialog>
  );
}
