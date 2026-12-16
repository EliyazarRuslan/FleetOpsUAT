'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useMemo } from 'react';
import type { VehicleCheckDetail } from '../_lib/types';
import ReadOnlyDiagram from './ReadOnlyDiagram';
import { MarksTable, PhotoGrid, ReadingsPanel, Signatures } from './DetailSections';

interface CheckDetailBodyProps {
  detail: VehicleCheckDetail;
  onOpenCheck: (id: string) => void;
  /** Rule-split sections instead of cards (the Vehicle checks drawer); Pre-open's embed keeps the cards. */
  flat?: boolean;
}

function Section({ title, children, aside, flat }: { title: string; children: React.ReactNode; aside?: React.ReactNode; flat: boolean }) {
  return (
    <section
      // flat-allow: Pre-open (unswept) still embeds this body as cards
      className={flat ? 'flex flex-col gap-3 border-b border-[var(--color-warm-border)] py-4 last:border-b-0' : 'card flex flex-col gap-3 p-5'}
      aria-label={title}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="section-title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Drawing + marks lead (that's what staff open a check for); evidence and paperwork follow. */
export default function CheckDetailBody({ detail, onOpenCheck, flat = false }: CheckDetailBodyProps) {
  const numbers = useMemo(() => new Map(detail.marks.map((m, i) => [m.id, i + 1])), [detail.marks]);
  const { condition, voucher } = detail;
  return (
    <div className={flat ? 'flex flex-col px-6 py-2' : 'flex flex-col gap-4 p-6'}>
      <Section flat={flat} title="Damage" aside={<span className="text-xs tabular-nums text-neutral-500">{detail.marks.length} mark{detail.marks.length === 1 ? '' : 's'}</span>}>
        <ReadOnlyDiagram diagramType={condition.diagramType} marks={detail.marks} numbers={numbers} />
        <MarksTable marks={detail.marks} numbers={numbers} />
      </Section>
      <Section flat={flat} title="Readings">
        <ReadingsPanel detail={detail} onOpenCheck={onOpenCheck} />
        {condition.remarks && <p className="text-sm text-neutral-600"><span className="font-medium text-ink">Remarks: </span>{condition.remarks}</p>}
      </Section>
      <Section flat={flat} title="Photos" aside={<span className="text-xs tabular-nums text-neutral-500">{detail.photos.length}</span>}>
        <PhotoGrid photos={detail.photos} numbers={numbers} />
      </Section>
      {voucher && (
        <Section
          flat={flat}
          title="Voucher"
          aside={voucher.pdfUrl ? (
            <a href={voucher.pdfUrl} target="_blank" rel="noopener noreferrer" className="dashboard-touch touch-link interactive rounded-sm text-sm font-medium text-[var(--color-primary-accessible)] hover:underline">
              Open PDF
            </a>
          ) : <span className="text-xs text-neutral-500">No PDF yet</span>}
        >
          <Signatures signatures={voucher.signatures} />
          <p className="text-sm text-neutral-600">
            {voucher.sentAt
              ? <>Sent to <span className="font-medium text-ink">{voucher.sentTo ?? 'customer'}</span> at {fmtDateTime(voucher.sentAt)}</>
              : 'Customer copy not emailed.'}
          </p>
        </Section>
      )}
    </div>
  );
}
