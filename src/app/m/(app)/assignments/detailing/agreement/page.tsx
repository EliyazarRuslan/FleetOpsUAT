'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import MobileButton from '@/components/mobile/kit/MobileButton';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOnline } from '@/lib/mobile/useOnline';
import { agreementBackRoute } from '@/lib/mobile/routes';
import { agreementBase, giveUpAndMarkUnable, SIGN_UPLOADING_NOW, signAgreementOffline } from '../_lib/agreementOfflineSign';
import { markJobCardsChanged } from '../_lib/loadDetailingCard';
import { useAgreementSigning } from '../_lib/useAgreementSigning';
import AgreementPages from './_components/AgreementPages';
import AgreementSignForm, { type AgreementSignSubmit } from './_components/AgreementSignForm';
import UnableSheet, { type UnableReason } from './_components/UnableSheet';
import SendCopySheet from './_components/SendCopySheet';
import { errorText, placementOf, SignedBanner, SignedPanel, UnablePanel, type DrawnSignature } from './_components/AgreementPanels';

/** The signature just drawn, as an object URL revoked when replaced or on leaving. */
function useDrawnSignature() {
  const [drawn, setDrawn] = useState<DrawnSignature | null>(null);
  const minted = useRef<string | null>(null);
  useEffect(() => () => {
    if (minted.current) URL.revokeObjectURL(minted.current);
  }, []);
  const keep = (signingId: string, png: Blob) => {
    if (typeof URL.createObjectURL !== 'function') return;
    if (minted.current) URL.revokeObjectURL(minted.current);
    minted.current = URL.createObjectURL(png);
    setDrawn({ signingId, url: minted.current });
  };
  return { drawn, keep };
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- one screen with its sign / unable / send flows; each panel and sheet is already its own component
function AgreementSignContent({ assignmentId, from }: { assignmentId: string; from: string | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const online = useOnline();
  const { user, logout } = useMobileAuth();
  const { view, isLoading, error, pending, refresh, refreshPending, applyStatus } = useAgreementSigning(assignmentId);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const { drawn, keep } = useDrawnSignature();
  const [unableOpen, setUnableOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);

  const back = () => router.push(agreementBackRoute(assignmentId, from));
  /** A 401 means the session is gone: sign out (clears this phone's copies) and go to login. */
  const sessionGone = (err: unknown) => {
    if (!(err instanceof MobileApiError) || err.status !== 401) return false;
    logout();
    router.replace('/m/login');
    return true;
  };
  useEffect(() => {
    if (error) sessionGone(error);
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- reacts to a new load error only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  /** Sent: show the server's answer and re-read; queued: only the phone's queue (no doomed offline fetch). */
  const settle = async (sent: boolean) => {
    if (!sent) return refreshPending();
    markJobCardsChanged(queryClient, assignmentId);
    return refresh();
  };

  const sign = async ({ png, fields }: AgreementSignSubmit) => {
    if (!view) return;
    setBusy(true);
    setFormError(null);
    try {
      const result = await signAgreementOffline({
        assignmentId, signingId: view.signingId, originalSha256: view.originalSha256, png, fields,
      });
      keep(view.signingId, png);
      if (result.status === 'signed') applyStatus(result.signing);
      await settle(result.status === 'signed');
    } catch (err) {
      console.error('[agreement-signing] sign failed', err);
      if (!sessionGone(err)) setFormError(errorText(err, 'The signature could not be saved — try again.'));
    } finally {
      setBusy(false);
    }
  };

  const unable = async (reason: UnableReason, note: string) => {
    if (!view) return;
    setBusy(true);
    try {
      // Any sign still queued is held, and dropped only once the can't-sign is saved.
      const result = await giveUpAndMarkUnable({
        assignmentId, signingId: view.signingId, originalSha256: view.originalSha256, reason, note,
      });
      setUnableOpen(false);
      if (result.status === 'in-flight') {
        setFormError(SIGN_UPLOADING_NOW);
        await refresh();
        return;
      }
      if (result.status === 'unable') applyStatus(result.signing);
      await settle(result.status === 'unable');
    } catch (err) {
      console.error('[agreement-signing] unable failed', err);
      if (!sessionGone(err)) setFormError(errorText(err, 'Could not save — try again.'));
      setUnableOpen(false);
      // The queue is as it was (a held sign is released): show it, and the server's state.
      await refresh().catch((e: unknown) => console.error('[agreement-signing] refresh failed', e));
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
      if (!sessionGone(err)) setSendError(errorText(err, 'The email could not be sent — try again.'));
    } finally {
      setBusy(false);
    }
  };

  const body = () => {
    if (isLoading) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>;
    // The queue answers first: a queued write shows even when the agreement itself is not on the phone.
    const signQueued = pending === 'sign' && view?.status !== 'signed';
    const unableQueued = pending === 'unable' && view?.status !== 'unable';
    if (!view && signQueued) return <SignedBanner queued />;
    if (!view && unableQueued) return <UnablePanel queued />;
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
    if (signQueued || view.status === 'signed') {
      return (
        <>
          {formError && <p role="alert" className="text-mobile-support font-medium text-[var(--status-danger-fg)]">{formError}</p>}
          <SignedPanel
          view={view} drawn={drawn} queued={signQueued} online={online}
          onSend={() => { setSendError(null); setSendOpen(true); }}
          onUnable={() => { setFormError(null); setUnableOpen(true); }}
          />
        </>
      );
    }
    if (unableQueued || view.status === 'unable') return <UnablePanel queued={unableQueued} />;
    if (!view.canSign) {
      return <MobileEmptyState title="Not open for signing" description="This visit can no longer take the agreement signature." />;
    }
    return (
      <div className="flex flex-col gap-6">
        <AgreementPages urls={view.pageImageUrls} signPage={view.signPage} placement={placementOf(view)} />
        <AgreementSignForm
          key={view.signingId}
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

/** One screen state per job: moving to another `?id=` starts clean. */
export default function AgreementSignPage() {
  const params = useSearchParams();
  const assignmentId = params.get('id') ?? '';
  return <AgreementSignContent key={assignmentId} assignmentId={assignmentId} from={params.get('from')} />;
}
