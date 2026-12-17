'use client';

import { fmtNumber } from '@/lib/format/number';
import { useMemo } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { checkMarksOf, checkPhotosOf, markNumbers, photoCaption } from '../../_lib/assessment/format';
import type { AssessmentView } from '../../_lib/assessment/types';
import { energyText } from '../../_lib/format';
import { MarksTable, PhotoGrid } from '../DetailSections';
import ReadOnlyDiagram from '../ReadOnlyDiagram';
import AssessmentPanel from './AssessmentPanel';

const km = (v: number | null | undefined) => (v == null ? '—' : `${fmtNumber(v)} km`);

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-sm font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function ReadingsAndChecklist({ view }: { view: AssessmentView }) {
  const { readings, compareDetail, checklist } = view.inputs;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3">
        <Reading label="Out" value={readings.out ? `${km(readings.out.odometerKm)} · ${energyText(readings.out)}` : 'No check-out'} />
        <Reading label="In" value={`${km(readings.in.odometerKm)} · ${energyText(readings.in)}`} />
        <Reading label="Driven" value={km(compareDetail.kmDriven)} />
        <Reading label="Cleanliness" value={checklist.cleanliness ? checklist.cleanliness.toLowerCase() : '—'} />
      </dl>
      <div className="flex flex-wrap gap-1.5">
        {checklist.missingItems.length > 0 && <StatusBadge tone="warning" size="sm">{checklist.missingItems.length} missing item{checklist.missingItems.length === 1 ? '' : 's'}</StatusBadge>}
        {checklist.warningLights && <StatusBadge tone="danger" size="sm">Warning lights on</StatusBadge>}
      </div>
    </div>
  );
}

/** Left column: what the customer signed for — new damage on the drawing, photos, readings. */
export default function AssessmentEvidence({ view }: { view: AssessmentView }) {
  const marks = useMemo(() => checkMarksOf(view.inputs.marks), [view.inputs.marks]);
  const numbers = useMemo(() => markNumbers(view.inputs.marks), [view.inputs.marks]);
  const photos = useMemo(() => checkPhotosOf(view.inputs.photos), [view.inputs.photos]);
  return (
    <div className="flex flex-col border-b border-[var(--color-warm-border)] lg:border-b-0 lg:border-r lg:pr-6">
      <AssessmentPanel title="New damage" aside={<span className="text-xs tabular-nums text-neutral-500">{marks.length} new</span>}>
        <ReadOnlyDiagram diagramType={view.inputs.diagramType} marks={marks} numbers={numbers} />
        <MarksTable marks={marks} numbers={numbers} />
      </AssessmentPanel>
      <AssessmentPanel title="Photos" aside={<span className="text-xs tabular-nums text-neutral-500">{photos.length}</span>}>
        <PhotoGrid photos={photos} numbers={numbers} captionOf={photoCaption} />
      </AssessmentPanel>
      <AssessmentPanel title="Readings">
        <ReadingsAndChecklist view={view} />
      </AssessmentPanel>
    </div>
  );
}
