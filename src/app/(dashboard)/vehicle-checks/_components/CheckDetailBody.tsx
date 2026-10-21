'use client';

import { useMemo } from 'react';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { VehicleCheckDetail } from '../_lib/types';
import ReadOnlyDiagram from './ReadOnlyDiagram';
import { MarksTable, PhotoGrid, ReadingsPanel, Signatures } from './DetailSections';

interface CheckDetailBodyProps {
  detail: VehicleCheckDetail;
  onOpenCheck: (id: string) => void;
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-3 p-5" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="section-title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Drawing + marks lead (that's what staff open a check for); evidence and paperwork follow. */
export default function CheckDetailBody({ detail, onOpenCheck }: CheckDetailBodyProps) {
  const numbers = useMemo(() => new Map(detail.marks.map((m, i) => [m.id, i + 1])), [detail.marks]);
  const { condition, voucher } = detail;
  return (
    <div className="flex flex-col gap-4 p-6">
      <Section title="Damage" aside={<span className="text-xs tabular-nums text-neutral-500">{detail.marks.length} mark{detail.marks.length === 1 ? '' : 's'}</span>}>
        <ReadOnlyDiagram diagramType={condition.diagramType} marks={detail.marks} numbers={numbers} />
        <MarksTable marks={detail.marks} numbers={numbers} />
      </Section>
      <Section title="Readings">
        <ReadingsPanel detail={detail} onOpenCheck={onOpenCheck} />
        {condition.remarks && <p className="text-sm text-neutral-600"><span className="font-medium text-charcoal">Remarks: </span>{condition.remarks}</p>}
      </Section>
      <Section title="Photos" aside={<span className="text-xs tabular-nums text-neutral-500">{detail.photos.length}</span>}>
        <PhotoGrid photos={detail.photos} numbers={numbers} />
      </Section>
      {voucher && (
        <Section
          title="Voucher"
          aside={voucher.pdfUrl ? (
            <a href={voucher.pdfUrl} target="_blank" rel="noopener noreferrer" className="interactive rounded-sm text-sm font-medium text-[var(--color-primary-accessible)] hover:underline">
              Open PDF
            </a>
          ) : <span className="text-xs text-neutral-500">No PDF yet</span>}
        >
          <Signatures signatures={voucher.signatures} />
          <p className="text-sm text-neutral-600">
            {voucher.sentAt
              ? <>Sent to <span className="font-medium text-charcoal">{voucher.sentTo ?? 'customer'}</span> at {fmtSgDateTime(voucher.sentAt)}</>
              : 'Customer copy not emailed.'}
          </p>
        </Section>
      )}
    </div>
  );
}
