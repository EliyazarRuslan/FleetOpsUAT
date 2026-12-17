import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, TruncCell } from '@/components/ui/table';
import CceText from '../CceText';
import { fixKnownTypos } from './fleetDisplay';
import type { ColumnDef } from './genericFleetTypes';

/** Free-text cap: tight below xl so a register fits its card at a 1024px viewport. */
const LONG_CAP = 'max-w-[7rem] xl:max-w-[8rem] min-[1400px]:max-w-[10rem] 2xl:max-w-[16rem]';

/** Read-only rendering of one generic-tab value, by column kind. */
export default function GenericCellDisplay({ column, value, interactive }: { column: ColumnDef; value: unknown; interactive?: boolean }) {
  const badge = column.badge?.(value);
  if (badge) return <StatusBadge tone={badge.tone} size="sm">{badge.text}</StatusBadge>;
  if (column.kind === 'cce') return <CceText value={value} interactive={interactive} className={LONG_CAP} />;
  const text = column.format ? column.format(value) : String(value ?? '');
  if (column.kind === 'plate') return <PlateCell plate={text} />;
  if (column.kind === 'long') return <TruncCell text={fixKnownTypos(text)} interactive={interactive} className={LONG_CAP} />;
  if (!text) return <span className="text-decor">—</span>;
  // Dates and numbers stay on one line; short free text (statuses) may wrap.
  if (column.type === 'date' || column.type === 'number' || column.format) return <span className="whitespace-nowrap">{text}</span>;
  return <span className="inline-block max-w-[8rem]">{text}</span>;
}
