import StatusBadge from '@/components/ui/StatusBadge';
import { isContractExpired } from './contract';
import { dateOrDash } from './format';

/** End date with an "Expired" pill stacked under it once it has passed
 *  (stacked, not inline, so the column stays narrow at 1024px). */
export default function ContractEnd({ date }: { date: string | null }) {
  const expired = isContractExpired(date);
  return (
    <span className="inline-flex flex-col items-start gap-0.5 whitespace-nowrap tabular-nums">
      {dateOrDash(date)}
      {expired && <StatusBadge tone="danger" size="sm">Expired</StatusBadge>}
    </span>
  );
}
