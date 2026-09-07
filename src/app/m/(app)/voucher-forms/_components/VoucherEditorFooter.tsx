'use client';

import Button from '@/components/ui/Button';

interface VoucherEditorFooterProps {
  /** Signed voucher — offer the PDF instead of Generate. */
  readOnly: boolean;
  /** Absent PDF disables View PDF. */
  hasPdf: boolean;
  canGenerate: boolean;
  /** Template marks at least one slot required (drives the hint copy). */
  hasRequiredSlots: boolean;
  generating: boolean;
  saving: boolean;
  /**
   * The last autosave was parked in the offline queue rather than confirmed
   * by the server (`useVoucherDraft`'s `savedOffline`). Optional so callers
   * that haven't wired it through yet keep compiling.
   */
  savedOffline?: boolean;
  /** The voucher left DRAFT elsewhere (signed/voided) while this device still had it open. */
  locked?: boolean;
  generateError: string;
  onViewPdf: () => void;
  onGenerate: () => void;
}

/** Sticky action bar: View PDF for signed vouchers, Generate for drafts. */
export default function VoucherEditorFooter({
  readOnly,
  hasPdf,
  canGenerate,
  hasRequiredSlots,
  generating,
  saving,
  savedOffline = false,
  locked = false,
  generateError,
  onViewPdf,
  onGenerate,
}: VoucherEditorFooterProps) {
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      {generateError && (
        <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {generateError}
        </p>
      )}
      {!readOnly && !generateError && savedOffline && (
        <p role="status" className="mb-2 text-center text-xs text-[var(--color-warning)]">
          Saved on phone — will sync
        </p>
      )}
      {readOnly ? (
        locked ? (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs text-[var(--color-warning)]">
            Locked — voucher was signed/changed elsewhere
          </p>
        ) : (
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={!hasPdf}
            onClick={onViewPdf}
          >
            View PDF
          </Button>
        )
      ) : (
        <>
          {!canGenerate && (
            <p className="mb-2 text-center text-xs text-neutral-500">
              {hasRequiredSlots
                ? 'Capture the required signatures to generate the voucher.'
                : 'Capture a signature to generate the voucher.'}
            </p>
          )}
          <Button
            type="button"
            size="lg"
            className="w-full"
            loading={generating}
            disabled={!canGenerate || generating || saving}
            onClick={onGenerate}
          >
            Generate voucher
          </Button>
        </>
      )}
    </div>
  );
}
