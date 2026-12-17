'use client';

import { TruncCell } from '@/components/ui/table';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { UNASSIGNED_LABEL, cleanCce } from './cceDisplay';

/**
 * A CCE / owner cell: the person's name (CCE codes resolve through the
 * people directory; one line + tooltip), or a muted "Unassigned".
 * `className` overrides the 12rem cap. Display only — the code is stored.
 */
export default function CceText({ value, emptyLabel = UNASSIGNED_LABEL, className, interactive }: { interactive?: boolean; value: unknown; emptyLabel?: string; className?: string }) {
  const { name } = usePeopleDirectory();
  const code = cleanCce(value);
  if (!code) return <span className="whitespace-nowrap text-neutral-500">{emptyLabel}</span>;
  return <TruncCell interactive={interactive} text={name(code)} className={className ?? 'max-w-[12rem]'} />;
}
