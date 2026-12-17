'use client';

import Input from '@/components/ui/Input';
import { MAX_CHILD_SEATS, type AdditionalItems } from '@/lib/limousineTrip';
import { creditNoteOf, discountPercentOf, seatCountOf } from '../_lib/preJobCharges';
import type { CreditAvailability } from './useNewJobCosts';

const OUTSIDE_CITY_OPTIONS = [true, false] as const;

/** New Transfer job with an account: pay its base fare with a Master contract's Limousine credit. */
export interface CreditClaim {
  on: boolean;
  /** A credit is left on the contract for the PU date. */
  available: boolean;
  availability: CreditAvailability;
  pickupDate: string;
  onToggle: () => void;
}

function CreditSwitch({ claim }: { claim: CreditClaim }) {
  const { on, available, availability } = claim;
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-warm-border)] pt-3 sm:col-span-4">
      <button type="button" role="switch" aria-checked={on} aria-labelledby="lj-claim-credit-label" aria-describedby="lj-claim-credit-note"
        disabled={!available} onClick={claim.onToggle}
        className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
      >
        <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full border transition-colors group-disabled/switch:border-warm-border group-disabled/switch:bg-disabled-bg ${on ? 'group-enabled/switch:border-[var(--color-primary)] group-enabled/switch:bg-[var(--color-primary)]' : 'group-enabled/switch:border-[var(--color-warm-border)] group-enabled/switch:bg-neutral-200'}`}>
          <span aria-hidden="true" className={`inline-block size-5 rounded-full ${!available ? 'bg-disabled-fg shadow-none' : 'bg-[var(--color-white)] shadow'} transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </span>
      </button>
      <span id="lj-claim-credit-label" className={`text-sm font-semibold ${available ? 'text-ink' : 'text-disabled-fg'}`}>Claim from Limousine credit</span>
      <span id="lj-claim-credit-note" role="status" className={`text-xs ${availability.state === 'error' ? 'text-[var(--status-danger-fg)]' : 'text-neutral-500'}`}>
        {creditNoteOf(availability, claim.pickupDate)}
      </span>
    </div>
  );
}

function OutsideCityPicker({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span id="lj-outside-city" className="label-th">Outside city area</span>
      <div role="radiogroup" aria-labelledby="lj-outside-city" aria-describedby="lj-outside-city-description" className="inline-flex h-10 w-fit shrink-0 rounded-md [&>button:first-child]:rounded-l-md [&>button:last-child]:rounded-r-md border border-[var(--color-warm-border)] bg-surface-raised">
        {OUTSIDE_CITY_OPTIONS.map((opt) => (
          <button key={String(opt)} type="button" role="radio" aria-checked={value === opt} onClick={() => onChange(opt)}
            className={`interactive touch-hit inline-flex items-center px-4 text-sm font-semibold ${opt ? '' : 'border-l border-[var(--color-warm-border)]'} ${value === opt ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
            {opt ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Customer discount — off the customer charge only; the subcon cost is unchanged. A Master contract's rates are final. */
function DiscountField({ items, masterContract, onItems }: { items: AdditionalItems; masterContract: boolean; onItems: (patch: Partial<AdditionalItems>) => void }) {
  if (masterContract) {
    return (
      <div className="grid gap-1">
        <Input id="lj-discount" className="w-40" label="Discount (%)" value="0" disabled aria-describedby="lj-discount-note" />
        <p id="lj-discount-note" className="text-xs text-neutral-500">Master Contract in Play</p>
      </div>
    );
  }
  return (
    <Input id="lj-discount" className="w-40" label="Discount (%)" type="number" inputMode="decimal" min={0} max={100} step={0.01}
      placeholder="0" value={items.discountPercent ? String(items.discountPercent) : ''}
      onChange={(e) => onItems({ discountPercent: discountPercentOf(e.target.value) })} />
  );
}

const SEAT_FIELDS = [['boosterSeats', 'Booster seat'], ['babySeats', 'Baby seat']] as const;

/** Additional items: booster / baby seats (counts) and an outside-city-area
 *  pickup/dropoff (Yes / No) — priced from Rates → General rates → Additional charges. */
export default function PreJobCharges({ items, onItems, masterContract, creditClaim }: {
  items: AdditionalItems;
  onItems: (patch: Partial<AdditionalItems>) => void;
  masterContract: boolean;
  /** Shown for a new Transfer job with an account. */
  creditClaim: CreditClaim | null;
}) {
  return (
    <section aria-labelledby="lj-pre-job-charges-heading" className="grid grid-cols-1 items-center gap-3 rounded-lg border border-[var(--color-warm-border)] p-3 sm:grid-cols-4">
      <h3 id="lj-pre-job-charges-heading" className="mb-1 text-xs !text-xs font-semibold text-ink sm:col-span-4">Pre-Job Charges</h3>
      {SEAT_FIELDS.map(([key, label]) => (
        <Input key={key} id={`lj-${key}`} className="w-40" label={label} type="number" inputMode="numeric" min={0} max={MAX_CHILD_SEATS} step={1}
          value={String(items[key])}
          onChange={(e) => onItems({ [key]: seatCountOf(e.target.value) })} />
      ))}
      <OutsideCityPicker value={items.outsideCity} onChange={(outsideCity) => onItems({ outsideCity })} />
      <DiscountField items={items} masterContract={masterContract} onItems={onItems} />
      <p id="lj-outside-city-description" className="text-xs text-neutral-500 sm:col-span-4">Outside city area: Woodlands, Jurong Island, Shipyards, Tuas, Airbase and Naval Base.</p>
      {creditClaim && <CreditSwitch claim={creditClaim} />}
    </section>
  );
}
