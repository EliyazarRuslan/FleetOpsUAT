'use client';

import { useState } from 'react';
import SignaturePad from '@/components/mobile/SignaturePad';
import type { Issue, StepId } from '@/lib/accidents/mobile/steps';
import { InsuredBlock, MissingList, NoticeText, Tick } from './ReviewParts';
import { YesNoField } from './Fields';
import { patchSection, type StepProps } from './stepProps';
import type { SignFlow } from './useSignFlow';

interface StepReviewProps extends StepProps {
  issues: readonly Issue[];
  witness: string;
  flow: SignFlow;
  onGo: (step: StepId) => void;
}

function SignaturesPanel({ disabled, flow, blocked }: { disabled: boolean; flow: SignFlow; blocked: string }) {
  const [driver, setDriver] = useState<Blob | null>(null);
  const [holderHere, setHolderHere] = useState(false);
  const [holder, setHolder] = useState<Blob | null>(null);
  const reason = blocked || (!driver ? 'The driver signs in the box above.' : holderHere && !holder ? 'The policyholder signs, or answer No.' : '');
  return (
    <section aria-labelledby="sign-heading" className="card flex flex-col gap-3 p-4">
      <h3 id="sign-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Signatures</h3>
      <p className="m-0 text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">Actual driver&apos;s signature</p>
      <SignaturePad onChange={setDriver} disabled={disabled || flow.busy} />
      <YesNoField label="Is the policyholder here to sign too?" value={holderHere} onChange={setHolderHere} disabled={disabled || flow.busy} />
      {holderHere && (
        <>
          <p className="m-0 text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">Policyholder&apos;s signature</p>
          <SignaturePad onChange={setHolder} disabled={disabled || flow.busy} />
        </>
      )}
      {(reason || flow.error) && <p role="alert" className="m-0 text-mobile-support font-semibold text-[var(--color-warning)]">{flow.error || reason}</p>}
      <button
        type="button"
        disabled={disabled || flow.busy || Boolean(reason)}
        onClick={() => driver && void flow.sign(driver, holderHere ? holder : null)}
        className="interactive min-h-12 rounded-md bg-[var(--color-primary)] px-4 text-mobile-body font-semibold text-charcoal disabled:opacity-50"
      >
        {flow.busy ? 'Signing…' : 'Sign and lock the statement'}
      </button>
      <p className="m-0 text-mobile-support text-neutral-600">Signing locks the statement. Changes after that go through the office.</p>
    </section>
  );
}

/** Step 7 — summary, office block, notice + PDPA, declaration, signatures. */
export default function StepReview({ form, set, disabled, issues, witness, flow, onGo, errorAt }: StepReviewProps) {
  const pdpa = form.declaration?.pdpaAcknowledged === true;
  const declared = form.declaration?.declarationAccepted === true;
  const put = (patch: Partial<NonNullable<typeof form.declaration>>) => patchSection(form, set, 'declaration', { witnessedBy: witness, ...patch });
  const missing = issues.filter((i) => i.step !== 'review');
  const ticked = pdpa && declared;
  const blocked = missing.length > 0 ? 'Finish the steps listed above first.' : !ticked ? 'Tick both boxes after the driver has read the notice.' : '';
  return (
    <div className="flex flex-col gap-4">
      <MissingList issues={issues} onGo={onGo} />
      <InsuredBlock insured={form.insured} />
      <NoticeText />
      <Tick label="The driver has read the notice and gives the PDPA consent" checked={pdpa} onChange={(v) => put({ pdpaAcknowledged: v })} disabled={disabled} error={errorAt('declaration.pdpaAcknowledged')} />
      <Tick label="The driver declares the particulars are true" checked={declared} onChange={(v) => put({ declarationAccepted: v })} disabled={disabled} error={errorAt('declaration.declarationAccepted')} />
      <p className="m-0 text-mobile-support text-neutral-700">Witnessed by <strong className="text-charcoal">{witness}</strong> (you)</p>
      <SignaturesPanel disabled={disabled} flow={flow} blocked={blocked} />
    </div>
  );
}
