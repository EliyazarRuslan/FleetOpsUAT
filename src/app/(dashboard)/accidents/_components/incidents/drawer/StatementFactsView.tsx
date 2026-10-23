'use client';

import { fmtSgDateTime } from '@/lib/sgTime';
import { groupName, type StatementFacts, type StatementPerson } from './statementModel';

interface StatementFactsViewProps {
  facts: StatementFacts;
  /** Present when the user may reveal NRICs. */
  onReveal?: (person: StatementPerson) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="label-th">{label}</dt>
      <dd className="mt-0.5 text-sm text-charcoal">{children}</dd>
    </div>
  );
}

function PersonRow({ person, onReveal }: { person: StatementPerson; onReveal?: (p: StatementPerson) => void }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
      <span className="text-xs text-neutral-500">{groupName(person.group)}</span>
      <span className="font-medium text-charcoal">{person.name}</span>
      {person.detail && <span className="text-neutral-600">{person.detail}</span>}
      {person.nricMasked && <span className="font-mono text-xs text-neutral-600">{person.nricMasked}</span>}
      {onReveal && person.target && (
        <button type="button" onClick={() => onReveal(person)} className={`interactive rounded text-xs font-medium text-charcoal underline underline-offset-2 ${FOCUS}`} aria-label={`Reveal NRIC of ${groupName(person.group).toLowerCase()} ${person.name}`}>
          Reveal NRIC
        </button>
      )}
    </li>
  );
}

/** Accident date/place, the people involved (masked NRICs) and the driver's account. */
export default function StatementFactsView({ facts, onReveal }: StatementFactsViewProps) {
  const people = [facts.driver, ...facts.thirdParties].filter((p): p is StatementPerson => p !== null);
  const masked = [...facts.passengers, ...facts.injured].filter((p) => p.target);
  return (
    <div className="space-y-3">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Fact label="Accident date">{facts.occurredAt ? fmtSgDateTime(facts.occurredAt) : '—'}</Fact>
        <Fact label="Location">{facts.location ?? '—'}</Fact>
        <Fact label="Passengers">{facts.passengers.length}</Fact>
        <Fact label="Injured persons">{facts.injured.length}</Fact>
      </dl>
      {people.length + masked.length > 0 && (
        <ul className="space-y-1" aria-label="People on this statement">
          {[...people, ...masked].map((p) => <PersonRow key={p.key} person={p} onReveal={onReveal} />)}
        </ul>
      )}
      {facts.circumstances && (
        <div>
          <p className="label-th">Circumstances</p>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-neutral-700">{facts.circumstances}</p>
        </div>
      )}
    </div>
  );
}
