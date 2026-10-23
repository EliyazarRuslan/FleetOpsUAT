'use client';

import type { DraftForm } from '@/lib/accidents/mobile/draft';
import { AreaField } from './Fields';
import { InjuredCards, ThirdPartyCards } from './PeopleCards';
import { patchSection, type StepProps } from './stepProps';

type Parties = NonNullable<DraftForm['parties']>;

/** Step 4 — third parties (at least one when two or more vehicles are involved) and injured persons. */
export default function StepParties({ form, masks, set, errorAt, disabled }: StepProps) {
  const p: Parties = form.parties ?? {};
  const put = (patch: Partial<Parties>) => patchSection(form, set, 'parties', patch);
  const vehicles = form.conditions?.vehiclesInvolved ?? 1;
  const needThirdParty = vehicles >= 2;
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="tp-heading" className="flex flex-col gap-3">
        <h3 id="tp-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Third parties</h3>
        <p className="m-0 text-mobile-support text-neutral-600">
          {needThirdParty ? `${vehicles} vehicles were involved — add every other vehicle.` : 'Only this vehicle was involved. Add a third party if there was one.'}
        </p>
        {errorAt('parties.thirdParties') && <p role="alert" className="m-0 text-mobile-support text-[var(--color-danger)]">{errorAt('parties.thirdParties')}</p>}
        <ThirdPartyCards people={p.thirdParties ?? []} onChange={(thirdParties) => put({ thirdParties })} masks={masks} errorAt={errorAt} disabled={disabled} path="parties.thirdParties" />
      </section>
      <section aria-labelledby="inj-heading" className="flex flex-col gap-3">
        <h3 id="inj-heading" className="m-0 text-mobile-body font-semibold text-charcoal">Injured persons</h3>
        <InjuredCards people={p.injured ?? []} onChange={(injured) => put({ injured })} masks={masks} errorAt={errorAt} disabled={disabled} path="parties.injured" />
      </section>
      <AreaField
        label="Anything else about the other parties"
        rows={3}
        value={p.notes}
        onChange={(notes) => put({ notes })}
        hint="The paper form's overflow box — optional"
        disabled={disabled}
      />
    </div>
  );
}
