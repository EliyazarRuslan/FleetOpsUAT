import StatusBadge from '@/components/ui/StatusBadge';
import { isContractExpired } from './contract';
import { dateOrDash } from './format';

/** End date plus an "Expired" pill once it has passed. */
export default function ContractEnd({ date }: { date: string | null }) {
  const expired = isContractExpired(date);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      {dateOrDash(date)}
      {expired && <StatusBadge tone="danger" size="sm">Expired</StatusBadge>}
    </span>
  );
}
