'use client';

import { useState } from 'react';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import VoucherFieldInput from './VoucherFieldInput';
import { detailKeyOf, sectionProgress } from './formHelpers';
import type { VoucherFieldValue, VoucherFormData, VoucherSection } from '@/lib/vehicleVouchers/types';

interface VoucherSectionCardProps {
  section: VoucherSection;
  /** 1-based position — the printed vouchers number their blocks. */
  index: number;
  data: VoucherFormData;
  onChange: (key: string, value: VoucherFieldValue) => void;
  disabled?: boolean;
  readOnly?: boolean;
}

/**
 * One page-block of the voucher as a collapsible card. Half-width fields pair
 * up automatically: the grid is two columns and full-width fields span both,
 * so consecutive `half` fields (date + time, in/out readings) sit side by side
 * the way they do on paper.
 */
export default function VoucherSectionCard({
  section,
  index,
  data,
  onChange,
  disabled = false,
  readOnly = false,
}: VoucherSectionCardProps) {
  const [open, setOpen] = useState(true);
  const progress = sectionProgress(section, data);

  return (
    <section className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="interactive flex min-h-[56px] w-full items-center gap-3 px-4 text-left"
      >
        <span
          className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
            progress.complete
              ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]'
              : 'bg-[var(--color-muted-bg)] text-neutral-500'
          }`}
        >
          {index}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-[var(--color-charcoal)]">
            {section.title}
          </span>
          {progress.total > 0 && (
            <span className="text-[10px] font-semibold uppercase tracking-label text-neutral-400">
              {progress.filled} of {progress.total} filled
            </span>
          )}
        </span>
        <svg
          aria-hidden
          className={`size-4 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {open && section.fields.length > 0 && (
        <div className="grid grid-cols-2 gap-3 border-t border-[var(--color-warm-border)] p-4">
          {section.fields.map((field) => {
            const key = voucherFieldValueKey(section.key, field.key);
            const detailKey = detailKeyOf(section.key, field.key);
            const detail = data[detailKey];
            return (
              <div key={field.key} className={field.half ? 'col-span-1' : 'col-span-2'}>
                <VoucherFieldInput
                  field={field}
                  value={data[key]}
                  detail={typeof detail === 'string' ? detail : ''}
                  onChange={(value) => onChange(key, value)}
                  onDetailChange={(value) => onChange(detailKey, value)}
                  disabled={disabled}
                  readOnly={readOnly}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
