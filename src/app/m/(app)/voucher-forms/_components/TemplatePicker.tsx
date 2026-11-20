'use client';

import { useSyncExternalStore } from 'react';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { PREOPEN_FAMILY, VOUCHER_FAMILIES, type VoucherFamily, type VoucherFamilyId } from '@/lib/vehicleVouchers/families';
import { CONDITION_REQUIRED_MESSAGE } from '@/lib/vehicleVouchers/retired';
import { usePreopenConfig } from './preopen/usePreopenConfig';

const subscribeNever = (): (() => void) => () => {};
/** Server and hydration render the list; the client then switches to the real flag without a mismatch. */
const SERVER_SNAPSHOT = true;

interface TemplatePickerProps {
  onPick: (family: VoucherFamily) => void;
}

/** The paper book's spine code — the fastest way to tell three similar tiles apart. */
const MONOGRAM: Record<VoucherFamilyId, string> = {
  'rental-st': 'ST',
  'rental-lt': 'LT',
  exchange: 'EX',
  'pre-open': 'PO',
};

/**
 * The three voucher forms. Passenger or commercial is not a choice here: it
 * comes from the job's vehicle (or one question after the job, when the
 * vehicle cannot tell). The forms take readings and damage from vehicle
 * condition, so with it off none is offered (the server refuses to create one too).
 *
 * Pre-open QC: the Pre-Open Check joins the list only when the pre-open and
 * vehicle-condition flags are both on AND the server reports the pre-open
 * schema ready; otherwise the three forms. The config query is disabled with
 * the pre-open flag off, so off stays request-free.
 */
export default function TemplatePicker({ onPick }: TemplatePickerProps) {
  const enabled = useSyncExternalStore(subscribeNever, conditionEnabled, () => SERVER_SNAPSHOT);
  const { schemaReady } = usePreopenConfig();
  if (!enabled) {
    return (
      <p role="status" className="card p-4 text-mobile-support text-[var(--color-charcoal)]">
        {CONDITION_REQUIRED_MESSAGE}
      </p>
    );
  }
  const families = preopenQcEnabledInBrowserBundle() && schemaReady ? [...VOUCHER_FAMILIES, PREOPEN_FAMILY] : VOUCHER_FAMILIES;
  return (
    <div className="space-y-3">
      <p className="m-0 px-1 text-mobile-support text-neutral-600">
        Passenger or commercial is taken from the job’s vehicle.
      </p>
      <ul aria-label="Voucher forms" className="space-y-2">
        {families.map((family) => (
          <li key={family.id}>
            <button
              type="button"
              onClick={() => onPick(family)}
              className="interactive card flex min-h-16 w-full items-center gap-3 p-4 text-left hover:border-[var(--color-primary)]"
            >
              <span
                aria-hidden
                className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-[var(--color-charcoal)] font-mono text-mobile-label font-bold tracking-label text-[var(--color-primary)]"
              >
                {MONOGRAM[family.id]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
                  {family.label}
                </span>
                <span className="mt-0.5 block break-words text-mobile-support text-neutral-600">{family.summary}</span>
              </span>
              <svg className="size-4 shrink-0 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
