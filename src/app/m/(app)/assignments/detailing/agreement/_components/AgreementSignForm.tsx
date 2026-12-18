'use client';

import { useId, useState } from 'react';
import SignaturePad from '@/components/mobile/SignaturePad';
import MobileButton from '@/components/mobile/kit/MobileButton';
import { cn } from '@/lib/utils';
import type { AgreementSignerFields } from '../../_lib/agreementOfflineSign';
import {
  designationError, ID_NOTE_MAX, idNoteError, LATIN1_MESSAGE, NAME_MAX, nameError, nricError,
} from '../../_lib/agreementTypes';

export interface AgreementSignSubmit {
  png: Blob;
  fields: AgreementSignerFields;
}

interface AgreementSignFormProps {
  /** The hirer's name on file, if any. */
  prefillName: string | null;
  /** The CCR witnessing (the signed-in user). */
  witnessName: string;
  busy?: boolean;
  error?: string | null;
  onSign: (input: AgreementSignSubmit) => void;
  /** Opens "Can't get signature"; omitted when that is not on offer. */
  onUnable?: () => void;
  /** Clock for the witness line (tests). */
  now?: () => Date;
}

const INPUT = 'h-12 w-full min-w-0 rounded-md border bg-white px-3 text-mobile-body text-charcoal placeholder:text-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]';

function witnessTime(d: Date): string {
  return d.toLocaleString('en-SG', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Singapore',
  });
}

/** Not blank, yet failing: a character the PDF cannot print or too long. */
function invalidNow(raw: string): boolean {
  return raw.trim() !== '' && (nameError(raw) === LATIN1_MESSAGE || raw.trim().length > NAME_MAX);
}

function FieldError({ id, text }: { id: string; text: string }) {
  if (!text) return null;
  return <p id={id} className="text-mobile-label font-medium text-[var(--status-danger-fg)]">{text}</p>;
}

/** Name, designation, NRIC (or no-NRIC note): the values printed beside the signature. */
function SignerFields(props: {
  base: string; busy: boolean; show: (k: string) => boolean; touch: (k: string) => void;
  name: string; setName: (v: string) => void; designation: string; setDesignation: (v: string) => void;
  nric: string; setNric: (v: string) => void; noNric: boolean; setNoNric: (v: boolean) => void;
  idNote: string; setIdNote: (v: string) => void;
}) {
  const { base, busy, show, touch } = props;
  // A value that can never pass (a script the PDF cannot print, a full-length bad NRIC) shows at once —
  // a prefilled name is never blurred, and tapping a disabled button blurs nothing.
  const nameErr = show('name') || invalidNow(props.name) ? nameError(props.name) : '';
  const desErr = show('designation') || invalidNow(props.designation) ? designationError(props.designation) : '';
  const nricErr = props.noNric
    ? (show('nric') ? idNoteError(props.idNote) : '')
    : (show('nric') || props.nric.trim().length >= 4 ? nricError(props.nric) : '');
  const described = (id: string, err: string) => (err ? id : undefined);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-name`} className="text-mobile-label font-semibold text-neutral-600">Name</label>
        <input
          id={`${base}-name`} value={props.name} maxLength={NAME_MAX} disabled={busy} autoComplete="off"
          aria-invalid={nameErr ? true : undefined} aria-describedby={[`${base}-name-hint`, described(`${base}-name-err`, nameErr)].filter(Boolean).join(' ')}
          onChange={(e) => props.setName(e.target.value)} onBlur={() => touch('name')}
          className={cn(INPUT, nameErr ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]')}
        />
        <p id={`${base}-name-hint`} className="text-mobile-label text-neutral-500">Check the name matches the customer&apos;s ID</p>
        <FieldError id={`${base}-name-err`} text={nameErr} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-designation`} className="text-mobile-label font-semibold text-neutral-600">
          Designation <span className="font-normal text-neutral-500">(optional)</span>
        </label>
        <input
          id={`${base}-designation`} value={props.designation} maxLength={NAME_MAX} disabled={busy} autoComplete="off"
          aria-invalid={desErr ? true : undefined} aria-describedby={described(`${base}-designation-err`, desErr)}
          onChange={(e) => props.setDesignation(e.target.value)} onBlur={() => touch('designation')}
          className={cn(INPUT, desErr ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]')}
        />
        <FieldError id={`${base}-designation-err`} text={desErr} />
      </div>
      <div className="flex flex-col gap-1">
        {props.noNric ? (
          <>
            <label htmlFor={`${base}-idnote`} className="text-mobile-label font-semibold text-neutral-600">Passport no. or note</label>
            <input
              id={`${base}-idnote`} value={props.idNote} maxLength={ID_NOTE_MAX} disabled={busy} autoComplete="off"
              aria-invalid={nricErr ? true : undefined} aria-describedby={described(`${base}-nric-err`, nricErr)}
              onChange={(e) => props.setIdNote(e.target.value)} onBlur={() => touch('nric')}
              className={cn(INPUT, nricErr ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]')}
            />
          </>
        ) : (
          <>
            <label htmlFor={`${base}-nric`} className="text-mobile-label font-semibold text-neutral-600">NRIC / FIN (last 4)</label>
            <div className="flex items-center gap-2">
              <span aria-hidden className="font-mono text-mobile-body tracking-widest text-neutral-500">XXXXX</span>
              <input
                id={`${base}-nric`} value={props.nric} maxLength={4} disabled={busy} autoComplete="off"
                autoCapitalize="characters" spellCheck={false} placeholder="123A"
                aria-invalid={nricErr ? true : undefined} aria-describedby={described(`${base}-nric-err`, nricErr)}
                onChange={(e) => props.setNric(e.target.value.toUpperCase())} onBlur={() => touch('nric')}
                className={cn(INPUT, 'w-28 font-mono tracking-widest', nricErr ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]')}
              />
            </div>
          </>
        )}
        <FieldError id={`${base}-nric-err`} text={nricErr} />
        <label className="interactive mt-1 flex min-h-11 items-center gap-2 text-mobile-support text-charcoal">
          <input
            type="checkbox" checked={props.noNric} disabled={busy}
            onChange={(e) => props.setNoNric(e.target.checked)}
            className="size-5 accent-[var(--color-primary)]"
          />
          No NRIC/FIN
        </label>
      </div>
    </div>
  );
}

/**
 * The customer signs here: printed values, the pad, the agreement tick, then
 * Sign agreement — enabled only once the pad has ink, the name and the
 * NRIC (or the no-NRIC note) are valid and the box is ticked.
 */
export default function AgreementSignForm({
  prefillName, witnessName, busy = false, error, onSign, onUnable, now = () => new Date(),
}: AgreementSignFormProps) {
  const base = useId();
  const [witnessAt] = useState(() => witnessTime(now()));
  const [name, setName] = useState(prefillName ?? '');
  const [designation, setDesignation] = useState('');
  const [nric, setNric] = useState('');
  const [noNric, setNoNric] = useState(false);
  const [idNote, setIdNote] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [png, setPng] = useState<Blob | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (k: string) => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  const show = (k: string) => touched.has(k);

  const idOk = noNric ? !idNoteError(idNote) : !nricError(nric);
  const ready = png !== null && !nameError(name) && !designationError(designation) && idOk && agreed && !busy;

  const submit = () => {
    if (!ready || !png) return;
    onSign({
      png,
      fields: {
        name: name.trim(),
        designation: designation.trim(),
        ...(noNric ? { noNric: true, idNote: idNote.trim() } : { nricLast4: nric.trim().toUpperCase() }),
        signedAt: now().toISOString(),
      },
    });
  };

  return (
    <section aria-labelledby={`${base}-title`} className="flex flex-col gap-5">
      <h2 id={`${base}-title`} className="text-mobile-title font-semibold text-charcoal">Signed for and on behalf of the Hirer</h2>
      <SignerFields
        base={base} busy={busy} show={show} touch={touch}
        name={name} setName={setName} designation={designation} setDesignation={setDesignation}
        nric={nric} setNric={setNric} noNric={noNric} setNoNric={setNoNric} idNote={idNote} setIdNote={setIdNote}
      />
      <div className="flex flex-col gap-1">
        <p className="text-mobile-label font-semibold text-neutral-600">Customer&apos;s signature</p>
        <SignaturePad onChange={setPng} disabled={busy} />
      </div>
      <p className="text-mobile-support text-neutral-600">Witness: {witnessName} (you) · {witnessAt}</p>
      <label className="interactive flex min-h-12 items-start gap-3 text-mobile-body text-charcoal">
        <input
          type="checkbox" checked={agreed} disabled={busy}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-[var(--color-primary)]"
        />
        I have read and agree to the terms of this agreement
      </label>
      {error && <p role="alert" className="text-mobile-support font-medium text-[var(--status-danger-fg)]">{error}</p>}
      <MobileButton type="button" disabled={!ready} loading={busy} onClick={submit}>Sign agreement</MobileButton>
      {onUnable && (
        <button
          type="button"
          onClick={onUnable}
          disabled={busy}
          className="interactive self-center rounded-md px-2 py-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
        >
          Can&apos;t get signature
        </button>
      )}
    </section>
  );
}
