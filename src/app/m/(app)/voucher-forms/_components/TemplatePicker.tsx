'use client';

import { useSyncExternalStore } from 'react';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import { CONDITION_REQUIRED_MESSAGE } from '@/lib/vehicleVouchers/retired';
import type { VoucherCategory, VoucherTemplate } from '@/lib/vehicleVouchers/types';

const subscribeNever = (): (() => void) => () => {};
/** Server and hydration render the list; the client then switches to the real flag without a mismatch. */
const SERVER_SNAPSHOT = true;

interface TemplatePickerProps {
  onPick: (template: VoucherTemplate) => void;
}

/** Printed order of the voucher book: rentals, then exchanges. */
const CATEGORY_ORDER: readonly VoucherCategory[] = ['RENTAL', 'EXCHANGE'];

const CATEGORY_LABEL: Record<VoucherCategory, string> = {
  RENTAL: 'Rental',
  EXCHANGE: 'Exchange',
};

/** Vehicle class under the title (not a side column) so titles keep full width at 320px. */
function VehicleClassBadge({ vehicleClass }: { vehicleClass: NonNullable<VoucherTemplate['vehicleClass']> }) {
  const commercial = vehicleClass === 'COMMERCIAL';
  return (
    <span
      className={`mt-1 inline-block rounded-sm px-2 py-0.5 text-mobile-label font-bold uppercase tracking-label ${
        commercial ? 'bg-[var(--color-charcoal)] text-white' : 'bg-[var(--color-primary)] text-[var(--color-charcoal)]'
      }`}
    >
      {commercial ? 'Commercial' : 'Passenger'}
    </span>
  );
}

/**
 * The six voucher forms, grouped the way the paper book is. Vehicle class is
 * the fastest disambiguator between near-identical cards, so it carries the
 * only color on the tile: charcoal for commercial, gold for passenger. The
 * forms take readings and damage from vehicle condition, so with it off none
 * is offered (the server refuses to create one too).
 */
export default function TemplatePicker({ onPick }: TemplatePickerProps) {
  const enabled = useSyncExternalStore(subscribeNever, conditionEnabled, () => SERVER_SNAPSHOT);
  if (!enabled) {
    return (
      <p role="status" className="card p-4 text-mobile-support text-[var(--color-charcoal)]">
        {CONDITION_REQUIRED_MESSAGE}
      </p>
    );
  }
  return (
    <div className="space-y-6">
      {CATEGORY_ORDER.map((category) => {
        const templates = VOUCHER_TEMPLATES.filter((t) => t.category === category);
        if (templates.length === 0) return null;
        return (
          <section key={category}>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="m-0 text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
                {CATEGORY_LABEL[category]}
              </h2>
              <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
              <span className="text-mobile-label font-medium tabular-nums text-neutral-600">
                {templates.length}
              </span>
            </div>

            <ul className="space-y-2">
              {templates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => onPick(template)}
                    className="interactive card flex min-h-14 w-full items-center gap-3 p-4 text-left hover:border-[var(--color-primary)]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
                        {template.shortTitle}
                      </span>
                      {template.vehicleClass && <VehicleClassBadge vehicleClass={template.vehicleClass} />}
                      <span className="mt-0.5 block break-words text-mobile-support text-neutral-600">
                        {template.title}
                      </span>
                    </span>

                    <svg
                      className="size-4 shrink-0 text-neutral-300"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.7}
                      aria-hidden
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
