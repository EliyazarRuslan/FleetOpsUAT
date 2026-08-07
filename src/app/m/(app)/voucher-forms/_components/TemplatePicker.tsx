'use client';

import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import type { VoucherCategory, VoucherTemplate } from '@/lib/vehicleVouchers/types';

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

/**
 * The nine Goldbell voucher templates, grouped the way the paper book is.
 * Vehicle class is the fastest disambiguator between near-identical cards, so
 * it carries the only color on the tile: charcoal for commercial, gold for
 * passenger.
 */
export default function TemplatePicker({ onPick }: TemplatePickerProps) {
  return (
    <div className="space-y-6">
      {CATEGORY_ORDER.map((category) => {
        const templates = VOUCHER_TEMPLATES.filter((t) => t.category === category);
        if (templates.length === 0) return null;
        return (
          <section key={category}>
            <div className="mb-3 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
                {CATEGORY_LABEL[category]}
              </span>
              <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
              <span className="text-[10px] font-medium tabular-nums text-neutral-400">
                {templates.length}
              </span>
            </div>

            <ul className="space-y-2">
              {templates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => onPick(template)}
                    className="interactive card flex w-full items-center gap-3 p-4 text-left hover:border-[var(--color-primary)]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[var(--color-charcoal)]">
                        {template.shortTitle}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-neutral-500">
                        {template.title}
                      </span>
                    </span>

                    {template.vehicleClass && (
                      <span
                        className={`shrink-0 rounded-sm px-2 py-0.5 text-[10px] font-bold uppercase tracking-label ${
                          template.vehicleClass === 'COMMERCIAL'
                            ? 'bg-[var(--color-charcoal)] text-white'
                            : 'bg-[var(--color-primary)] text-[var(--color-charcoal)]'
                        }`}
                      >
                        {template.vehicleClass === 'COMMERCIAL' ? 'Commercial' : 'Passenger'}
                      </span>
                    )}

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
