'use client';

import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';

interface VoucherEditorFooterProps {
  /** Signed voucher — offer the PDF instead of Generate. */
  readOnly: boolean;
  /** Absent PDF disables View PDF. */
  hasPdf: boolean;
  canGenerate: boolean;
  /** Required signatures still missing (drives the inline reason). */
  missing: readonly string[];
  /** A field rule that holds Issue (the pre-open's completeness gate); outranks the signature reason. */
  holdReason?: string | null;
  generating: boolean;
  saving: boolean;
  /**
   * The last autosave was parked in the offline queue rather than confirmed
   * by the server (`useVoucherDraft`'s `savedOffline`).
   */
  savedOffline?: boolean;
  /** The voucher left DRAFT elsewhere (signed/voided) while this device still had it open. */
  locked?: boolean;
  generateError: string;
  onViewPdf: () => void;
  onGenerate: () => void;
}

const ISSUE_EFFECT = 'Creates the signed PDF and issues the voucher. It can no longer be edited.';

function generateReason(canGenerate: boolean, missing: readonly string[], saving: boolean, holdReason?: string | null): string | null {
  if (holdReason) return holdReason;
  if (canGenerate) return saving ? 'Saving your changes first…' : null;
  if (missing.length === 0) return 'Capture a signature to generate the voucher.';
  return `Still needed: ${missing.join(', ')}.`;
}

function FooterStatus({ error, savedOffline, readOnly }: { error: string; savedOffline: boolean; readOnly: boolean }) {
  if (error) {
    return (
      <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--color-danger)]">
        {error}
      </p>
    );
  }
  if (!readOnly && savedOffline) {
    return (
      <p role="status" className="font-medium text-[var(--color-warning)]">
        {WORK_STATUS['saved-on-phone'].label} — waiting to send
      </p>
    );
  }
  return null;
}

/** Sticky action bar: View PDF for signed vouchers, Generate (with its reason) for drafts. */
export default function VoucherEditorFooter({
  readOnly,
  hasPdf,
  canGenerate,
  missing,
  holdReason = null,
  generating,
  saving,
  savedOffline = false,
  locked = false,
  generateError,
  onViewPdf,
  onGenerate,
}: VoucherEditorFooterProps) {
  const status = <FooterStatus error={generateError} savedOffline={savedOffline} readOnly={readOnly} />;
  if (readOnly && locked) {
    return (
      <StickyActionBar
        status={
          <p role="alert" className="rounded-md border border-[var(--color-warning)]/40 bg-[var(--color-primary-50)] px-3 py-2 text-charcoal">
            Locked — this voucher was signed or changed on another device. Your copy can no longer be edited.
          </p>
        }
      />
    );
  }
  if (readOnly) {
    return (
      <StickyActionBar
        status={status}
        primary={{ label: 'View PDF', onClick: onViewPdf, disabledReason: hasPdf ? null : 'The PDF is not ready yet.' }}
      />
    );
  }
  return (
    <StickyActionBar
      status={status}
      primary={{
        label: 'Generate voucher',
        onClick: onGenerate,
        loading: generating,
        disabled: saving,
        disabledReason: generateReason(canGenerate, missing, saving, holdReason),
        effect: ISSUE_EFFECT,
      }}
    />
  );
}
