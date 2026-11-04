'use client';

interface ReplacementArrivalCheckProps {
  /** The visit is started and the replacement's HANDOVER reading is still due. */
  due: boolean;
  replacementVehicle: string;
  disabled: boolean;
  onOpen: () => void;
}

/**
 * Swap jobs: read the replacement's dashboard on arrival, while still sitting
 * in it, before the keys change hands (field feedback 2026-10-26). Filing it
 * here means Delivered and Completed Job no longer ask; skipping it leaves
 * Completed Job asking as before.
 */
export default function ReplacementArrivalCheck({ due, replacementVehicle, disabled, onOpen }: ReplacementArrivalCheckProps) {
  if (!due) return null;
  return (
    <section aria-label="Replacement handover check" className="flex flex-col gap-1.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3">
      <p className="text-mobile-support text-charcoal">
        On arrival, before handing over the keys: read <span className="font-semibold">{replacementVehicle}</span> while you are still in it.
      </p>
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className="interactive min-h-11 rounded-md border border-charcoal bg-white px-4 text-mobile-body font-semibold text-charcoal disabled:opacity-50"
      >
        Replacement handover check
      </button>
    </section>
  );
}
