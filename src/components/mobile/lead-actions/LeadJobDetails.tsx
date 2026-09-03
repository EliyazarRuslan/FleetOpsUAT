import { formatRelative } from '@/lib/mobile/format';
import type { RecoveryDto } from '@/lib/mobile/types';

/** Read-only job facts shown above the lead's action menu. */
export default function LeadJobDetails({ recovery, title }: { recovery: RecoveryDto; title: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]/60 px-3.5 py-3 text-xs">
      <DetailLine label="Vehicle" value={`${title}${recovery.vehicleModel ? ` · ${recovery.vehicleModel}` : ''}`} />
      {recovery.summary && <DetailLine label="Job" value={recovery.summary} />}
      {recovery.location && <DetailLine label="Location" value={recovery.location} />}
      {recovery.customerName && (
        <CustomerLine name={recovery.customerName} phone={recovery.customerPhone} />
      )}
      <DetailLine label="Reported" value={formatRelative(recovery.reportedAt)} />
      {recovery.replacementNeeded && (
        <DetailLine label="Replacement" value="Required — not assigned yet" />
      )}
      {recovery.replacementVehicle && (
        <DetailLine label="Replacement" value={`Issued — ${recovery.replacementVehicle}`} />
      )}
      {recovery.assigneeName && <DetailLine label="Held by" value={recovery.assigneeName} />}
      {recovery.holdStatus && <DetailLine label="On hold" value={holdLabel(recovery)} />}
    </div>
  );
}

/** "Pending replacement — reason" / "Pended — reason". */
function holdLabel(recovery: RecoveryDto): string {
  const status = recovery.holdStatus === 'PEND_REPLACEMENT' ? 'Pending replacement' : 'Pended';
  return `${status}${recovery.holdReason ? ` — ${recovery.holdReason}` : ''}`;
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex gap-2 py-0.5">
      <span className="w-20 shrink-0 font-semibold uppercase tracking-[0.08em] text-neutral-400">
        {label}
      </span>
      <span className="min-w-0 text-neutral-700">{value}</span>
    </p>
  );
}

/** Customer name with a tappable tel: link when a phone is on file. */
function CustomerLine({ name, phone }: { name: string; phone?: string | null }) {
  return (
    <p className="flex gap-2 py-0.5">
      <span className="w-20 shrink-0 font-semibold uppercase tracking-[0.08em] text-neutral-400">
        Customer
      </span>
      <span className="min-w-0 text-neutral-700">
        {name}
        {phone && (
          <>
            {' · '}
            <a
              href={`tel:${phone.replace(/[^+\d]/g, '')}`}
              className="font-semibold text-[var(--color-primary-dark)] underline underline-offset-2"
            >
              {phone}
            </a>
          </>
        )}
      </span>
    </p>
  );
}
