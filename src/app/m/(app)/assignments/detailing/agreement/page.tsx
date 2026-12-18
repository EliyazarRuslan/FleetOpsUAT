'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import MobileButton from '@/components/mobile/kit/MobileButton';
import Spinner from '@/components/ui/spinner';
import { getMobileToken, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOnline } from '@/lib/mobile/useOnline';
import { detailingFormRoute } from '@/lib/mobile/routes';
import { openPdfFrom } from '@/app/m/(app)/voucher-forms/_components/openPdf';
import { agreementBase, markUnableOffline, signAgreementOffline } from '../_lib/agreementOfflineSign';
import { useAgreementSigning } from '../_lib/useAgreementSigning';
import { QUEUED_MESSAGE, type AgreementSigningView } from '../_lib/agreementTypes';
import AgreementPages from './_components/AgreementPages';
import AgreementSignForm, { type AgreementSignSubmit } from './_components/AgreementSignForm';
import UnableSheet, { type UnableReason } from './_components/UnableSheet';
import SendCopySheet from './_components/SendCopySheet';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function placementOf(view: AgreementSigningView) {
  return view.box && view.pageWidth && view.pageHeight
    ? { box: view.box, pageWidth: view.pageWidth, pageHeight: view.pageHeight }
    : null;
}

async function loadSignedPdf(url: string): Promise<Blob> {
  const token = getMobileToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, cache: 'no-store' });
  if (!res.ok) throw new MobileApiError('Could not open the signed agreement.', res.status);
  return res.blob();
}

/** After a sign: the signed page with the signature in its box, then the PDF and Send copy once stamped. */
function SignedPanel({ view, signatureUrl, queued, online, onSend }: {
  view: AgreementSigningView; signatureUrl: string | null; queued: boolean; online: boolean; onSend: () => void;
}) {
  const [openError, setOpenError] = useState<string | null>(null);
  const ready = !queued && view.stampStatus === 'done' && Boolean(view.signedUrl);
  const page = view.signPage ?? view.pageCount;
  const open = () => {
    setOpenError(null);
    if (view.signedUrl) {
      openPdfFrom(() => loadSignedPdf(view.signedUrl as string)).catch((err: unknown) => {
        console.error('[agreement-signing] could not open the signed copy', err);
        setOpenError(errorText(err, 'Could not open the signed agreement.'));
      });
    }
  };
  return (
    <section className="flex flex-col gap-4">
      <p role="status" className="rounded-md bg-[var(--status-success-bg)] px-3 py-2 text-mobile-support font-semibold text-[var(--status-success-fg)]">
        {queued ? QUEUED_MESSAGE : `Signed${view.signerName ? ` by ${view.signerName}` : ''}`}
      </p>
      {(signatureUrl || view.signPage) && (
        <AgreementPages urls={view.pageImageUrls} signPage={view.signPage} placement={placementOf(view)} only={[page]} signatureUrl={signatureUrl} />
      )}
      {ready ? (
        <div className="flex flex-col gap-2">
          <MobileButton type="button" variant="secondary" onClick={open}>Open signed PDF</MobileButton>
          <MobileButton type="button" onClick={onSend} disabled={!online}>Email customer a copy</MobileButton>
          {!online && <p className="text-mobile-label text-neutral-500">Email needs signal.</p>}
          {openError && <p role="alert" className="text-mobile-label text-[var(--status-danger-fg)]">{openError}</p>}
        </div>
      ) : (
        !queued && <p className="flex items-center gap-2 text-mobile-support text-neutral-600"><Spinner size="sm" /> Preparing the signed PDF…</p>
      )}
    </section>
  );
}

function UnablePanel({ queued }: { queued: boolean }) {
  return (
    <p role="status" className="rounded-md bg-[var(--color-muted-bg)] px-3 py-2 text-mobile-support font-semibold text-charcoal">
      {queued ? QUEUED_MESSAGE : "Marked as can't sign — the office will follow up."}
    </p>
  );
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- one screen with its sign / unable / send flows; each panel and sheet is already its own component
export default function AgreementSignPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const assignmentId = searchParams.get('id') ?? '';
  const online = useOnline();
  const { user } = useMobileAuth();
  const { view, isLoading, error, pending, refresh, applyStatus } = useAgreementSigning(assignmentId);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Object URL of the signature just drawn — shown in the box until the stamped PDF exists.
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const mintedRef = useRef<string | null>(null);
  useEffect(() => () => {
    if (mintedRef.current) URL.revokeObjectURL(mintedRef.current);
  }, []);
  const [unableOpen, setUnableOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);

  const back = () => router.push(detailingFormRoute(assignmentId));

  const sign = async ({ png, fields }: AgreementSignSubmit) => {
    if (!view) return;
    setBusy(true);
    setFormError(null);
    try {
      const result = await signAgreementOffline({
        assignmentId, signingId: view.signingId, originalSha256: view.originalSha256, png, fields,
      });
      if (typeof URL.createObjectURL === 'function') {
        if (mintedRef.current) URL.revokeObjectURL(mintedRef.current);
        mintedRef.current = URL.createObjectURL(png);
        setSignatureUrl(mintedRef.current);
      }
      if (result.status === 'signed') applyStatus(result.signing);
      await refresh();
    } catch (err) {
      console.error('[agreement-signing] sign failed', err);
      setFormError(errorText(err, 'The signature could not be saved — try again.'));
    } finally {
      setBusy(false);
    }
  };

  const unable = async (reason: UnableReason, note: string) => {
    if (!view) return;
    setBusy(true);
    try {
      const result = await markUnableOffline({
        assignmentId, signingId: view.signingId, originalSha256: view.originalSha256, reason, note,
      });
      if (result.status === 'unable') applyStatus(result.signing);
      setUnableOpen(false);
      await refresh();
    } catch (err) {
      console.error('[agreement-signing] unable failed', err);
      setFormError(errorText(err, 'Could not save — try again.'));
      setUnableOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const send = async (to: string[]) => {
    setBusy(true);
    setSendError(null);
    try {
      await mobileApi.post(`${agreementBase(assignmentId)}/send`, { to });
      setSendOpen(false);
      setSentNote(`Copy sent to ${to.join(', ')}`);
    } catch (err) {
      console.error('[agreement-signing] send failed', err);
      setSendError(errorText(err, 'The email could not be sent — try again.'));
    } finally {
      setBusy(false);
    }
  };

  const body = () => {
    if (isLoading) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>;
    if (!view) {
      if (error) {
        return (
          <MobileEmptyState
            tone="error"
            title={online ? "Couldn't load the agreement" : "You're offline"}
            description={online ? errorText(error, 'Try again.') : 'Open this agreement once with signal so it is saved on the phone.'}
            action={<MobileButton type="button" variant="secondary" onClick={() => void refresh()}>Try again</MobileButton>}
          />
        );
      }
      return <MobileEmptyState title="No agreement to sign" description="The office has not sent a rental agreement for this job." />;
    }
    if (pending === 'sign' || view.status === 'signed') {
      return <SignedPanel view={view} signatureUrl={signatureUrl} queued={pending === 'sign'} online={online} onSend={() => { setSendError(null); setSendOpen(true); }} />;
    }
    if (pending === 'unable' || view.status === 'unable') return <UnablePanel queued={pending === 'unable'} />;
    if (!view.canSign) {
      return <MobileEmptyState title="Not open for signing" description="This visit can no longer take the agreement signature." />;
    }
    return (
      <div className="flex flex-col gap-6">
        <AgreementPages urls={view.pageImageUrls} signPage={view.signPage} placement={placementOf(view)} />
        <AgreementSignForm
          prefillName={view.prefill.name}
          witnessName={user?.fullName || user?.email || 'CCR'}
          busy={busy}
          error={formError}
          onSign={(input) => void sign(input)}
          onUnable={() => { setFormError(null); setUnableOpen(true); }}
        />
      </div>
    );
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Rental agreement" leading={<MobileBackButton onClick={back} />} />
      <main className="flex flex-col gap-4 px-4 pb-24 pt-4">
        {sentNote && <p role="status" className="text-mobile-support font-semibold text-[var(--status-success-fg)]">{sentNote}</p>}
        {body()}
      </main>
      {unableOpen && <UnableSheet open busy={busy} onCancel={() => setUnableOpen(false)} onConfirm={(r, n) => void unable(r, n)} />}
      {sendOpen && view && (
        <SendCopySheet open initialEmails={view.prefill.emails} busy={busy} error={sendError} onCancel={() => setSendOpen(false)} onSend={(to) => void send(to)} />
      )}
    </div>
  );
}
