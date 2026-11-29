import Input from '@/components/ui/Input';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import { MediaThumb } from '@/components/ui/MediaThumb';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { cn } from '@/lib/utils';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import { EXPENSE_TYPE_OPTIONS } from './constants';
import type { VehicleExpenseRow } from './types';

interface VehicleExpensesSectionProps {
  rows: VehicleExpenseRow[];
  /** Receipt photos picked but not yet uploaded, parallel to `rows`. */
  pickedPhotos: PickedPhoto[][];
  onRowChange: (index: number, patch: Partial<VehicleExpenseRow>) => void;
  onRowPhotosChange: (index: number, photos: PickedPhoto[]) => void;
  onAddRow: () => void;
  onRemoveRow: (index: number) => void;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  busy: boolean;
  errors: (string | null)[];
  /** Job's plates for the per-row Vehicle select. */
  userVehicle: string;
  replacementVehicle: string;
  /** Planner marked replacement not needed — no replacement option. */
  hideReplacement: boolean;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

const SELECT_CLASS = cn(
  'h-11 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
  'appearance-none transition-colors',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
);

/** Yes/No segmented control matching the Jotform Billable/CCR Claim columns. */
function YesNo({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: '' | 'YES' | 'NO';
  onChange: (v: 'YES' | 'NO') => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-th" id={id}>{label}</span>
      <div role="group" aria-labelledby={id} className="flex rounded-lg border border-neutral-200 bg-white p-0.5">
        {(['YES', 'NO'] as const).map((opt) => (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt)}
            aria-pressed={value === opt}
            className={cn(
              'min-h-[36px] flex-1 rounded-md text-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              value === opt
                ? 'bg-[var(--color-primary)]/20 font-semibold text-charcoal'
                : 'text-neutral-500',
              disabled && 'cursor-default opacity-60',
            )}
          >
            {opt === 'YES' ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Vehicle Expenses — mirrors the legacy Jotform "Vehicle Expense" table:
 * Type · Amount · Billable to Customer · CCR Claim, plus receipt photos.
 * The photo picker appears once the billing decision is made.
 */
export default function VehicleExpensesSection({
  rows,
  pickedPhotos,
  onRowChange,
  onRowPhotosChange,
  onAddRow,
  onRemoveRow,
  locked,
  busy,
  errors,
  userVehicle,
  replacementVehicle,
  hideReplacement,
  view,
}: VehicleExpensesSectionProps) {
  return (
    <DetailingFormSection id="expenses" view={view}>
      <div className="flex flex-col gap-3">
        {rows.length === 0 && locked && (
          <p className="text-sm text-neutral-500">No expenses declared.</p>
        )}
        {rows.map((row, i) => (
          <div
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- positional draft rows with no stable identity; parallel pickedPhotos state is index-keyed too
            key={i}
            className="rounded-lg border border-neutral-200 bg-white p-3"
          >
            {/* Which of the job's plates the bill is for — finance bills by plate. */}
            <div className="mb-3 flex flex-col gap-1.5">
              <label htmlFor={`expense-vehicle-${i}`} className="label-th">Vehicle</label>
              <select
                id={`expense-vehicle-${i}`}
                value={row.forVehicle}
                onChange={(e) => onRowChange(i, { forVehicle: e.target.value as VehicleExpenseRow['forVehicle'] })}
                disabled={locked}
                className={cn(SELECT_CLASS, locked && 'bg-neutral-50 text-neutral-600')}
              >
                <option value="">— (unspecified)</option>
                {userVehicle && <option value="USER">{userVehicle} (user)</option>}
                {!hideReplacement && replacementVehicle && (
                  <option value="REPLACEMENT">{replacementVehicle} (replacement)</option>
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`expense-type-${i}`} className="label-th">Type</label>
                <select
                  id={`expense-type-${i}`}
                  value={row.type}
                  onChange={(e) => onRowChange(i, { type: e.target.value })}
                  disabled={locked}
                  className={cn(SELECT_CLASS, locked && 'bg-neutral-50 text-neutral-600')}
                >
                  <option value="">Select type…</option>
                  {EXPENSE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <Input
                label="Amount (SGD)"
                inputSize="lg"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={row.amount}
                onChange={(e) => onRowChange(i, { amount: e.target.value })}
                readOnly={locked}
                placeholder="e.g. 12.50"
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <YesNo
                id={`expense-billable-${i}`}
                label="Billable to customer"
                value={row.billable}
                onChange={(v) => onRowChange(i, { billable: v })}
                disabled={locked}
              />
              <YesNo
                id={`expense-ccrclaim-${i}`}
                label="CCR claim"
                value={row.ccrClaim}
                onChange={(v) => onRowChange(i, { ccrClaim: v })}
                disabled={locked}
              />
            </div>

            {/* Receipt photos — appear once the billing decision is made. */}
            {row.billable !== '' && (
              <div className="mt-3">
                {row.photoUrls.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {row.photoUrls.map((url, pi) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block size-14 overflow-hidden rounded-lg border border-neutral-200"
                        aria-label={`Open receipt ${pi + 1}`}
                      >
                        <MediaThumb url={url} alt={`Receipt ${pi + 1}`} />
                      </a>
                    ))}
                  </div>
                )}
                {!locked && (
                  <MobilePhotoPicker
                    label="Receipt photos"
                    value={pickedPhotos[i] ?? []}
                    onChange={(photos) => onRowPhotosChange(i, photos)}
                    disabled={busy}
                    pendingHint="Sent when you save or submit."
                  />
                )}
              </div>
            )}

            {errors[i] && (
              <p role="alert" className="mt-2 text-xs font-medium text-red-600">{errors[i]}</p>
            )}

            {!locked && (
              <button
                type="button"
                onClick={() => onRemoveRow(i)}
                className={cn(
                  'mt-2 flex items-center gap-1 text-xs font-medium text-neutral-400',
                  'transition-colors hover:text-red-600',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 rounded',
                )}
              >
                Remove expense
              </button>
            )}
          </div>
        ))}

        {!locked && (
          <button
            type="button"
            onClick={onAddRow}
            className={cn(
              'flex items-center gap-1.5 self-start py-1 text-sm font-medium',
              'text-[var(--color-primary-accessible)] transition-colors hover:text-[var(--color-primary-accessible-hover)]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 rounded',
            )}
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Add expense
          </button>
        )}
      </div>
    </DetailingFormSection>
  );
}
