import { useId } from 'react';
import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import type { VehicleOutcome } from './types';

interface VehicleOutcomeSectionProps {
  /** Recovery Form visits only — renders nothing otherwise. */
  show: boolean;
  value: VehicleOutcome;
  onChange: (next: VehicleOutcome) => void;
  /** Read-only — job filed / completed, or not started yet. */
  locked: boolean;
  error?: string;
  /** Workshop input — shown only for "Sent to workshop". */
  askWorkshop: boolean;
  workshopName: string;
  onWorkshopChange: (next: string) => void;
  workshopError?: string;
  /** Datalist suggestions (Settings → Workshops). */
  workshops: string[];
  /** Vendor input — shown only for "Outsourced". */
  askVendor: boolean;
  towVendor: string;
  onVendorChange: (next: string) => void;
  vendorError?: string;
  /** Datalist suggestions (Settings → Tow Vendors). */
  vendors: string[];
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

const OPTIONS: { value: Exclude<VehicleOutcome, ''>; title: string; hint: string; after: string }[] = [
  {
    value: 'RETURNED',
    title: 'Fixed on site',
    hint: 'Customer keeps their vehicle',
    after: 'Job → Completed',
  },
  {
    value: 'WORKSHOP',
    title: 'Sent to workshop',
    hint: 'Towed or driven in for repair',
    after: 'Job → Workshop',
  },
  {
    value: 'OUTSOURCED',
    title: 'Outsourced',
    hint: 'External vendor took the recovery over',
    after: 'Job → Completed',
  },
];

/**
 * Recovery Form: where the customer's vehicle is when the CCR leaves. Decides
 * whether Submit completes the job or parks it at Workshop for the CCE.
 */
export default function VehicleOutcomeSection(p: VehicleOutcomeSectionProps) {
  const { show, value, onChange, locked, error } = p;
  const listId = useId();
  const vendorListId = useId();
  if (!show) return null;
  return (
    <DetailingFormSection id="outcome" view={p.view}>
      <div role="radiogroup" aria-label="Where is the customer's vehicle now?" className="flex flex-col gap-2">
        <p className="text-sm text-neutral-600">Where is the customer&apos;s vehicle now?</p>
        {OPTIONS.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={locked}
              onClick={() => onChange(opt.value)}
              className={cn(
                'interactive flex w-full items-center gap-3 rounded-xl border-2 bg-white px-4 py-3 text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                selected
                  ? 'border-[var(--color-primary)] bg-[var(--color-cream)]'
                  : 'border-[var(--color-warm-border)] hover:border-[var(--color-primary)]',
                locked && 'opacity-70',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                  selected ? 'border-[var(--color-primary)]' : 'border-neutral-300',
                )}
              >
                {selected && <span className="size-2.5 rounded-full bg-[var(--color-primary)]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-charcoal">{opt.title}</span>
                <span className="block text-xs text-neutral-500">{opt.hint}</span>
              </span>
              <span className="shrink-0 font-display text-mobile-label font-bold uppercase tracking-label text-neutral-600">
                {opt.after}
              </span>
            </button>
          );
        })}
        {error && (
          <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">
            {error}
          </p>
        )}
        {p.askWorkshop && (
          <>
            <datalist id={listId}>
              {p.workshops.map((w) => <option key={w} value={w} />)}
            </datalist>
            <Input
              label="Workshop"
              required
              list={listId}
              value={p.workshopName}
              error={p.workshopError}
              onChange={(e) => p.onWorkshopChange(e.target.value)}
              readOnly={locked}
              autoComplete="off"
              placeholder="Which workshop did the vehicle go to?"
            />
          </>
        )}
        {p.askVendor && (
          <>
            <datalist id={vendorListId}>
              {p.vendors.map((v) => <option key={v} value={v} />)}
            </datalist>
            <Input
              label="Vendor"
              required
              list={vendorListId}
              value={p.towVendor}
              error={p.vendorError}
              onChange={(e) => p.onVendorChange(e.target.value)}
              readOnly={locked}
              autoComplete="off"
              placeholder="Who took the recovery over?"
            />
          </>
        )}
      </div>
    </DetailingFormSection>
  );
}
