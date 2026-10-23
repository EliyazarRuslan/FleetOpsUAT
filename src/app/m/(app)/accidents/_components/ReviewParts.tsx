'use client';

import {
  SAS_DECLARATION, SAS_IMPORTANT_NOTICE, SAS_PDPA_CLAUSE_A, SAS_PDPA_CLAUSES_BC, SAS_PDPA_LEAD, SAS_PDPA_PURPOSES,
  SAS_PDPA_PURPOSES_TAIL, SAS_PDPA_TITLE,
} from '@/lib/accidents/sasNotice';
import { STEPS, type Issue, type StepId } from '@/lib/accidents/mobile/steps';
import type { DraftForm } from '@/lib/accidents/mobile/draft';

const COVERAGE: Record<string, string> = { COMPREHENSIVE: 'Comprehensive', TPFT: 'Third party fire & theft', TP: 'Third party' };
const CLAIMING: Record<string, string> = { OWN: 'Own policy', THIRD_PARTY: 'Third party', RECORD_ONLY: 'Record purpose only' };

/** Office-filled insured block, read-only on the phone (blank prints blank). */
export function InsuredBlock({ insured }: { insured: DraftForm['insured'] }) {
  const i = insured ?? {};
  const rows: Array<[string, string | undefined]> = [
    ['Registered owner', i.registeredOwner], ['ROC / NRIC of owner', i.roc], ['Insurer', i.insurer],
    ['Coverage', i.coverage && COVERAGE[i.coverage]], ['Policy no.', i.policyNo], ['Claiming', i.claiming && CLAIMING[i.claiming]],
  ];
  return (
    <section aria-labelledby="insured-heading" className="card flex flex-col gap-2 p-4">
      <h3 id="insured-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Information of insured</h3>
      <p className="m-0 text-mobile-support text-neutral-600">Filled in by the office — not needed to sign.</p>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-mobile-support text-neutral-600">{label}</dt>
            <dd className="m-0 text-mobile-support font-semibold text-charcoal">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** What is still missing, per step, with a way back to it. */
export function MissingList({ issues, onGo }: { issues: readonly Issue[]; onGo: (step: StepId) => void }) {
  const steps = STEPS.filter((s) => s.id !== 'review' && issues.some((i) => i.step === s.id));
  if (steps.length === 0) return null;
  return (
    <section aria-labelledby="missing-heading" className="card flex flex-col gap-2 border-l-4 border-l-[var(--color-warning)] p-4">
      <h3 id="missing-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Still needed before the driver signs</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {steps.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onGo(s.id)} className="interactive flex min-h-11 w-full items-center justify-between rounded-lg px-2 text-left text-mobile-support">
              <span className="font-semibold text-charcoal">{s.label}</span>
              <span className="text-[var(--color-warning)]">{issues.filter((i) => i.step === s.id).length} to fix</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The GIA notice, PDPA consent and declaration — verbatim, as the driver signs against them. */
export function NoticeText() {
  return (
    <section aria-labelledby="notice-heading" className="card flex flex-col gap-2 p-4">
      <h3 id="notice-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Important notice</h3>
      <div tabIndex={0} aria-label="Important notice and PDPA consent" className="max-h-72 overflow-y-auto rounded-lg bg-[var(--color-cream)] p-3 text-mobile-support text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">
        <ol className="m-0 flex flex-col gap-2 pl-5">
          {SAS_IMPORTANT_NOTICE.map((p) => <li key={p}>{p}</li>)}
          <li>
            <strong>{SAS_PDPA_TITLE}</strong>
            <p className="my-1">{SAS_PDPA_LEAD}</p>
            <p className="my-1">{SAS_PDPA_CLAUSE_A}</p>
            {SAS_PDPA_PURPOSES.map((p) => <p key={p} className="my-1 pl-2">{p}</p>)}
            <p className="my-1">{SAS_PDPA_PURPOSES_TAIL}</p>
            {SAS_PDPA_CLAUSES_BC.map((p) => <p key={p} className="my-1">{p}</p>)}
          </li>
        </ol>
      </div>
      <p className="m-0 text-mobile-support font-semibold text-charcoal">Declaration: {SAS_DECLARATION}</p>
    </section>
  );
}

interface TickProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
}

export function Tick({ label, checked, onChange, disabled, error }: TickProps) {
  return (
    <div className="flex flex-col gap-1">
      <label className="interactive flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-2">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-primary)]" />
        <span className="text-mobile-support text-charcoal">{label}</span>
      </label>
      {error && <p className="m-0 text-mobile-support text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
