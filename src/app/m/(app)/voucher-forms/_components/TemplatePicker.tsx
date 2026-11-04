'use client';

import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { offeredTemplates } from '@/lib/vehicleVouchers/catalog';
import type { VoucherCategory, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { usePreopenConfig } from './preopen/usePreopenConfig';

interface TemplatePickerProps {
  onPick: (template: VoucherTemplate) => void;
}

/** Printed order of the voucher book: rentals, then exchanges, then the rest. */
const CATEGORY_ORDER: VoucherCategory[] = ['RENTAL', 'EXCHANGE', 'CHECKLIST', 'UNDERTAKING'];

const CATEGORY_LABEL: Record<VoucherCategory, string> = {
  RENTAL: 'Rental',
  EXCHANGE: 'Exchange / SWOP',
  CHECKLIST: 'CCE Checklist',
  UNDERTAKING: 'Undertaking',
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
 * The nine Goldbell voucher templates, grouped the way the paper book is.
 * Vehicle class is the fastest disambiguator between near-identical cards, so
 * it carries the only color on the tile: charcoal for commercial, gold for
 * passenger.
 */
export default function TemplatePicker({ onPick }: TemplatePickerProps) {
  // Pre-open QC: the pre-open template joins the checklist group only when the
  // pre-open and vehicle-condition flags are both on AND the server reports the
  // pre-open schema ready (HARD RULE 4); otherwise today's list. The config
  // query is disabled with the pre-open flag off, so off stays request-free.
  const { schemaReady } = usePreopenConfig();
  const offered = offeredTemplates(preopenQcEnabledInBrowserBundle() && conditionEnabled() && schemaReady);
  return (
    <div className="space-y-6">
      {CATEGORY_ORDER.map((category) => {
        const templates = offered.filter((t) => t.category === category);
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
