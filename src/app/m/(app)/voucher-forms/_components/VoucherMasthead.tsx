'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import type { VehicleVoucherForm, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { headerFacts, plateOf, templateProgress } from './voucherLegs';
import { CspDiv } from '@/components/security/Csp';


interface VoucherMastheadProps {
  template: VoucherTemplate;
  form: VehicleVoucherForm;
  formData: VoucherFormData;
}

const STATUS_BADGE: Record<VehicleVoucherForm['status'], { text: string; tone: 'success' | 'warning' | 'danger' }> = {
  DRAFT: { text: 'Draft', tone: 'warning' },
  SIGNED: { text: 'Signed', tone: 'success' },
  VOID: { text: 'Void', tone: 'danger' },
};

const CATEGORY_LABEL: Record<VoucherTemplate['category'], string> = {
  RENTAL: 'Rental voucher',
  EXCHANGE: 'Vehicle exchange',
  CHECKLIST: 'Readiness check',
  BREAKDOWN: 'Service breakdown',
};

/**
 * The document's identity block — the paper voucher's printed masthead, on
 * the phone. Charcoal band, gold rule, the voucher number as a mono readout,
 * the plate as a plate, and the who / which-job facts the CCR is about to
 * fill in. Agreement is optional.
 */
export default function VoucherMasthead({ template, form, formData }: VoucherMastheadProps) {
  const facts = headerFacts(template, formData);
  const plate = plateOf(form, template, formData);
  const progress = templateProgress(template, formData);
  const status = STATUS_BADGE[form.status] ?? STATUS_BADGE.DRAFT;

  return (
    <section
      aria-label="Voucher details"
      className="animate-voucher-rise relative overflow-hidden rounded-2xl border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] text-[var(--color-surface-raised)] shadow-[0_18px_40px_-24px_rgba(28,28,30,0.7)]"
    >
      {/* Atmosphere: a gold bloom top-right and a faint ruled-paper grid. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-[radial-gradient(circle,var(--color-primary)_0%,transparent_65%)] opacity-25"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_bottom,transparent_31px,white_32px)] [background-size:100%_32px]"
      />

      <div className="relative px-5 pb-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            {CATEGORY_LABEL[template.category]}
            {template.vehicleClass ? ` · ${template.vehicleClass.toLowerCase()}` : ''}
          </p>
          <StatusBadge tone={status.tone} size="sm">
            {status.text}
          </StatusBadge>
        </div>

        <h2 className="mt-2 font-display text-[1.45rem] font-semibold leading-tight tracking-tight text-white">
          {template.title}
        </h2>

        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-300">Voucher No.</p>
            <p className="font-mono text-2xl font-semibold tracking-tight text-[var(--color-primary)]">{form.voucherNo}</p>
          </div>
          {plate && (
            <span
              className="inline-flex h-10 items-center rounded-md border-2 border-white/80 bg-white px-3 font-mono text-lg font-bold tracking-[0.12em] text-[var(--color-charcoal)]"
              aria-label={`Vehicle ${plate}`}
            >
              {plate}
            </span>
          )}
        </div>

        {facts.length > 0 && (
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/10 pt-4">
            {facts.map((fact) => (
              <div key={fact.label} className="min-w-0">
                <dt className="text-mobile-label font-semibold uppercase tracking-label text-neutral-300">{fact.label}</dt>
                <dd className={`break-words text-sm ${fact.value ? 'text-white' : 'italic text-neutral-300'}`}>
                  {fact.value.trim() || (fact.label === 'Agreement' ? '—' : 'to fill in')}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-5">
          <div className="flex items-baseline justify-between text-mobile-label font-semibold uppercase tracking-label text-neutral-300">
            <span>Checklist</span>
            <span className="font-mono text-xs normal-case tracking-normal text-white">
              {progress.filled}
              <span className="text-neutral-300"> / {progress.total}</span>
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-xs bg-white/10" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Checklist completion">
            <CspDiv
              className="h-full rounded-xs bg-[var(--color-primary)] transition-[width] duration-500 ease-out"
              style={{ width: `${progress.pct}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
