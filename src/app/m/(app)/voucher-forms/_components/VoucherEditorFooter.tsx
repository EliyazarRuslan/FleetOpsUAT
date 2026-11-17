'use client';

import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';

interface VoucherEditorFooterProps {
  /** Signed voucher — the record is read-only. */
  readOnly: boolean;
  /** A PDF has been issued (final, or a draft's interim one). */
  hasPdf: boolean;
  /** Signatures on the server the PDF does not show yet — offer "Issue PDF". */
  needsIssue: boolean;
  issuing: boolean;
  saving: boolean;
  /**
   * The last autosave was parked in the offline queue rather than confirmed
   * by the server (`useVoucherDraft`'s `savedOffline`).
   */
  savedOffline?: boolean;
  /** The voucher left DRAFT elsewhere (signed/voided) while this device still had it open. */
  locked?: boolean;
  error: string;
  onViewPdf: () => void;
  onIssue: () => void;
}

const ISSUE_EFFECT = 'Issues the PDF for the stages signed so far.';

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

/**
 * Sticky action bar. The PDF is issued automatically after each signature,
 * so a draft offers "View PDF" once one exists, and "Issue PDF" only when
 * signatures are on the server that the PDF does not show yet (an earlier
 * issue failed). A signed voucher offers its PDF.
 */
export default function VoucherEditorFooter({
  readOnly,
  hasPdf,
  needsIssue,
  issuing,
  saving,
  savedOffline = false,
  locked = false,
  error,
  onViewPdf,
  onIssue,
}: VoucherEditorFooterProps) {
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
  const hasStatus = Boolean(error) || (!readOnly && savedOffline);
  const status = hasStatus ? <FooterStatus error={error} savedOffline={savedOffline} readOnly={readOnly} /> : undefined;
  const viewPdf = { label: 'View PDF', onClick: onViewPdf, disabledReason: hasPdf ? null : 'The PDF is not ready yet.' };
  if (readOnly) return <StickyActionBar status={status} primary={viewPdf} />;
  if (needsIssue) {
    return (
      <StickyActionBar
        status={status}
        primary={{ label: 'Issue PDF', onClick: onIssue, loading: issuing, disabled: saving, effect: ISSUE_EFFECT }}
        secondary={hasPdf ? { label: 'View PDF', onClick: onViewPdf, disabled: issuing } : null}
      />
    );
  }
  if (hasPdf) return <StickyActionBar status={status} primary={viewPdf} />;
  return hasStatus ? <StickyActionBar status={status} /> : null;
}
