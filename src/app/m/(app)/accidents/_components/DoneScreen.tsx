'use client';

import { useState } from 'react';
import Link from 'next/link';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';
import { mobileApi } from '@/lib/mobile/client';
import { openStatementPdf } from '@/lib/accidents/mobile/files';
import { generatePdf, statementPath } from '@/lib/accidents/mobile/sync';
import { TextField } from './Fields';

interface DoneScreenProps {
  statementRef: string;
  incidentNo: string | null;
  /** Signed on the server, or the sign is still on this phone. */
  queued: boolean;
  driverEmail: string | undefined;
}

function EmailCopy({ statementRef, driverEmail }: { statementRef: string; driverEmail: string | undefined }) {
  const [to, setTo] = useState(driverEmail ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function send() {
    setBusy(true);
    setMessage('');
    try {
      const list = to.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean).slice(0, 3);
      await mobileApi.post(`${statementPath(statementRef)}/email`, { to: list });
      setMessage(`Sent to ${list.join(', ')}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not send the email.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="email-heading" className="card flex flex-col gap-3 p-4">
      <h3 id="email-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Email a copy</h3>
      <TextField label="To" type="email" inputMode="email" value={to} onChange={setTo} hint="The driver's email on the form, or a Goldbell address. Up to 3, comma separated. NRICs are masked on this copy." />
      <button type="button" onClick={() => void send()} disabled={busy || !to.trim()} className="interactive min-h-11 rounded-md border border-[var(--color-warm-border)] bg-white px-4 text-mobile-body font-semibold text-charcoal disabled:opacity-50">
        {busy ? 'Sending…' : 'Send PDF'}
      </button>
      <p role="status" className="m-0 min-h-5 text-mobile-support text-neutral-700">{message}</p>
    </section>
  );
}

/** After signing: what happened, the PDF, and an email copy. */
export default function DoneScreen({ statementRef, incidentNo, queued, driverEmail }: DoneScreenProps) {
  const [message, setMessage] = useState('');
  const word = queued ? WORK_STATUS['saved-on-phone'] : WORK_STATUS.submitted;
  async function openPdf() {
    setMessage('');
    try {
      if ((await generatePdf(statementRef, false)) === 'queued') return setMessage('The PDF is made once the phone is back online.');
      await openStatementPdf(statementRef);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open the PDF.');
    }
  }
  return (
    <div className="flex flex-col gap-4 p-4">
      <section className="card flex flex-col gap-2 border-l-4 border-l-[var(--color-success)] p-4">
        <StatusWordBadge word={word} />
        <h2 className="m-0 text-mobile-body font-semibold text-charcoal">Statement signed{incidentNo ? ` · ${incidentNo}` : ''}</h2>
        <p className="m-0 text-mobile-support text-neutral-700">
          {queued ? 'It is locked on this phone and sends to the office when you are back online.' : 'The office has it. It can no longer be changed from the phone.'}
        </p>
      </section>
      {!queued && (
        <>
          <button type="button" onClick={() => void openPdf()} className="interactive min-h-12 rounded-md bg-charcoal px-4 text-mobile-body font-semibold text-white">
            Open the PDF
          </button>
          <p role="status" className="m-0 min-h-5 text-mobile-support text-neutral-700">{message}</p>
          <EmailCopy statementRef={statementRef} driverEmail={driverEmail} />
        </>
      )}
      <Link href="/m/accidents" className="interactive flex min-h-11 items-center justify-center rounded-md text-mobile-body font-semibold text-charcoal underline-offset-4 hover:underline">
        Back to accident reports
      </Link>
    </div>
  );
}
