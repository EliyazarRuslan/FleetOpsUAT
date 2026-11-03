'use client';

import type { ReactNode } from 'react';
import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import { STEPS } from '@/lib/accidents/mobile/steps';
import DoneScreen from './DoneScreen';
import StepAccident from './StepAccident';
import StepConditions from './StepConditions';
import StepDriver from './StepDriver';
import StepParties from './StepParties';
import StepPhotos from './StepPhotos';
import StepReview from './StepReview';
import StepSketch from './StepSketch';
import WizardChrome from './WizardChrome';
import { useWizard, type Wizard } from './useWizard';

function StepView({ w }: { w: Wizard }) {
  const { common, draft } = w;
  switch (w.step) {
    case 'accident': return <StepAccident {...common} vehicleNo={draft.dto?.vehicleNo ?? null} />;
    case 'driver': return <StepDriver {...common} />;
    case 'conditions': return <StepConditions {...common} />;
    case 'parties': return <StepParties {...common} />;
    case 'sketch':
      return (
        <StepSketch
          {...common} statementRef={w.statementRef} hasSketch={w.hasSketch} serverSketch={w.serverSketch}
          createQueued={draft.facts.createQueued} onSketchSaved={w.markSketchSaved}
        />
      );
    case 'photos':
      return <StepPhotos {...common} statementRef={w.statementRef} attachments={draft.dto?.attachments ?? []} facts={draft.facts} queuedPhotos={w.queuedPhotos} />;
    default:
      return <StepReview {...common} issues={w.issues} witness={w.witness} flow={w.flow} onGo={w.go} />;
  }
}

const notice = (text: string, role: 'alert' | 'status' = 'status') => (
  <p role={role} className="p-6 text-center text-mobile-support text-neutral-700">{text}</p>
);

/** Loading / failed / cancelled / signed — anything but the editable wizard. */
function gateScreen(w: Wizard): ReactNode | null {
  const { draft, flow } = w;
  if (draft.loadError) return notice(draft.loadError, 'alert');
  if (!draft.ready) return notice('Loading the statement…');
  if (draft.dto?.status === 'VOID') return notice('This statement was cancelled.');
  const signedHere = flow.outcome !== null;
  if (!signedHere && draft.dto?.status !== 'SIGNED' && !draft.facts.signQueued) return null;
  const queued = flow.outcome === 'queued' || (!signedHere && draft.dto?.status !== 'SIGNED');
  return <DoneScreen statementRef={w.statementRef} incidentNo={draft.dto?.incidentNo ?? null} queued={queued} driverEmail={draft.form.driver?.email} />;
}

/** The seven-step SAS capture for one statement (`ref` = id or cr-<clientReportId>). */
export default function AccidentWizard({ statementRef }: { statementRef: string }) {
  const w = useWizard(statementRef);
  const gate = gateScreen(w);
  if (gate) return gate;
  const nextStep = STEPS[w.index + 1];
  return (
    <div className="flex flex-1 flex-col">
      <WizardChrome stepIndex={w.index} incidentNo={w.draft.dto?.incidentNo ?? null} draft={w.draft} />
      <main className="flex flex-1 flex-col gap-4 p-4">
        <h2 className="m-0 text-mobile-body font-semibold text-charcoal">{STEPS[w.index].label}</h2>
        <StepView w={w} />
      </main>
      <StickyActionBar
        secondary={w.index > 0 ? { label: 'Back', onClick: w.back } : null}
        primary={nextStep ? { label: `Next: ${nextStep.label}`, onClick: w.next } : null}
        status={w.stepIssues.length > 0 && w.common.errorAt(w.stepIssues[0].path) ? `${w.stepIssues.length} to fix on this step — you can come back to it.` : null}
      />
    </div>
  );
}
