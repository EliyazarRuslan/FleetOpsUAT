import StatusBadge from '@/components/ui/StatusBadge';

/** Marks a service / test login (VAPT, AppAdmin, …). Such logins never appear in people pickers. */
export default function ServiceAccountBadge({ className }: { className?: string }) {
  return (
    <StatusBadge tone="neutral" size="sm" className={className}>
      <span title="Service or test account — hidden from people pickers">Service account</span>
    </StatusBadge>
  );
}
