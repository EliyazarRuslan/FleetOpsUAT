'use client';

import Button from '@/components/ui/Button';
import { COST_CLAIM_TYPE_LABELS, COST_TYPE_LABELS, PAYER_LABELS } from '@/lib/accidents/labels';
import type { CostLineDto } from '@/lib/accidents/web/types';
import { fmtMoney } from '@/lib/format/number';

interface CostLinesTableProps {
  lines: CostLineDto[];
  /** Omit both to render read-only. */
  onEdit?: (line: CostLineDto) => void;
  onRemove?: (line: CostLineDto) => void;
  busyId?: string | null;
}

const TH = 'label-th px-3 py-2 text-left';
const TD = 'px-3 py-2 align-top text-sm text-charcoal';

function LineActions({ line, onEdit, onRemove, busy }: { line: CostLineDto; onEdit: (l: CostLineDto) => void; onRemove: (l: CostLineDto) => void; busy: boolean }) {
  const name = `${COST_TYPE_LABELS[line.costType]} ${fmtMoney(line.amount)}`;
  return (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="sm" onClick={() => onEdit(line)} disabled={busy} aria-label={`Edit cost line ${name}`}>Edit</Button>
      <Button variant="ghost" size="sm" onClick={() => onRemove(line)} disabled={busy} aria-label={`Remove cost line ${name}`}>Remove</Button>
    </div>
  );
}

/** Cost lines: type, claim type, payer, amount (SGD), invoice no., note. */
export default function CostLinesTable({ lines, onEdit, onRemove, busyId }: CostLinesTableProps) {
  const editable = Boolean(onEdit && onRemove);
  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--color-warm-border)]">
      <table className="w-full min-w-[640px] border-collapse">
        <thead className="bg-[var(--color-muted-bg)]">
          <tr>
            <th scope="col" className={TH}>Type</th>
            <th scope="col" className={TH}>Claim type</th>
            <th scope="col" className={TH}>Payer</th>
            <th scope="col" className={`${TH} text-right`}>Amount (SGD)</th>
            <th scope="col" className={TH}>Invoice no.</th>
            <th scope="col" className={TH}>Note</th>
            {editable && <th scope="col" className={TH}><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-t border-[var(--color-warm-border)]">
              <td className={TD}>{COST_TYPE_LABELS[line.costType] ?? line.costType}</td>
              <td className={TD}>{COST_CLAIM_TYPE_LABELS[line.claimType] ?? line.claimType}</td>
              <td className={TD}>{PAYER_LABELS[line.payer] ?? line.payer}</td>
              <td className={`${TD} text-right tabular-nums`}>{fmtMoney(line.amount)}</td>
              <td className={TD}>{line.invoiceNo || '—'}</td>
              <td className={`${TD} max-w-[16rem] whitespace-pre-wrap break-words text-neutral-600`}>{line.note || '—'}</td>
              {onEdit && onRemove && (
                <td className={TD}><LineActions line={line} onEdit={onEdit} onRemove={onRemove} busy={busyId === line.id} /></td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
