import { TruncCell } from '@/components/ui/table';
import { UNASSIGNED_LABEL, cleanCce } from './cceDisplay';

/** A CCE / owner cell: the name (one line + tooltip), or a muted "Unassigned". `className` overrides the 12rem cap. */
export default function CceText({ value, emptyLabel = UNASSIGNED_LABEL, className }: { value: unknown; emptyLabel?: string; className?: string }) {
  const name = cleanCce(value);
  if (!name) return <span className="whitespace-nowrap text-neutral-400">{emptyLabel}</span>;
  return <TruncCell text={name} className={className ?? 'max-w-[12rem]'} />;
}
