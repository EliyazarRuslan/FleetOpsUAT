'use client';

import StepAccident from '@/app/m/(app)/accidents/_components/StepAccident';
import StepConditions from '@/app/m/(app)/accidents/_components/StepConditions';
import StepDriver from '@/app/m/(app)/accidents/_components/StepDriver';
import StepParties from '@/app/m/(app)/accidents/_components/StepParties';
import StepReview from '@/app/m/(app)/accidents/_components/StepReview';
import { InsuredBlock } from '@/app/m/(app)/accidents/_components/ReviewParts';
import type { StatementEditor } from '../_lib/useStatementEditor';
import WebStepPhotos from './WebStepPhotos';
import WebStepSketch from './WebStepSketch';

function ReviewStep({ e }: { e: StatementEditor }) {
  if (e.locked || e.viewOnly) {
    return (
      <div className="flex flex-col gap-4">
        <InsuredBlock insured={e.draft.form.insured} />
        {!e.locked && <p role="status" className="m-0 text-sm text-neutral-700">Signing needs permission to fill statements.</p>}
      </div>
    );
  }
  return <StepReview {...e.common} issues={e.issues} witness={e.witness} flow={e.flow} onGo={e.go} />;
}

/** The current step: the mobile form steps as-is; sketch, photos and signing wired for the web. */
export default function StepPanel({ e }: { e: StatementEditor }) {
  const { common, draft } = e;
  switch (e.step) {
    case 'accident': return <StepAccident {...common} vehicleNo={draft.dto?.vehicleNo ?? null} />;
    case 'driver': return <StepDriver {...common} />;
    case 'conditions': return <StepConditions {...common} />;
    case 'parties': return <StepParties {...common} />;
    case 'sketch':
      return <WebStepSketch {...common} caseId={e.caseId} reportId={e.reportId} draft={draft} hasSketch={e.hasSketch} onSketchSaved={e.markSketchSaved} />;
    case 'photos':
      return <WebStepPhotos {...common} caseId={e.caseId} reportId={e.reportId} attachments={draft.dto?.attachments ?? []} />;
    default:
      return <ReviewStep e={e} />;
  }
}
