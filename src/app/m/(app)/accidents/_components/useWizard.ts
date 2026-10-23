'use client';

import { useState } from 'react';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { issuesByStep, signIssues, STEPS, type Issue, type StepId } from '@/lib/accidents/mobile/steps';
import { ACCIDENT_KIND, statementPath } from '@/lib/accidents/mobile/sync';
import { errorLookup, type StepProps } from './stepProps';
import { useAccidentDraft, type AccidentDraft } from './useAccidentDraft';
import { useSignFlow, type SignFlow } from './useSignFlow';

export interface Wizard {
  statementRef: string;
  draft: AccidentDraft;
  flow: SignFlow;
  index: number;
  step: StepId;
  issues: Issue[];
  stepIssues: Issue[];
  common: StepProps;
  witness: string;
  hasSketch: boolean;
  serverSketch: boolean;
  queuedPhotos: number;
  markSketchSaved: () => void;
  go: (step: StepId) => void;
  next: () => void;
  back: () => void;
}

/** Everything the SAS wizard screen derives: step position, completeness, queue facts. */
export function useWizard(statementRef: string): Wizard {
  const { user } = useMobileAuth();
  const draft = useAccidentDraft(statementRef);
  const flow = useSignFlow(statementRef, draft);
  const { items } = useOfflineQueue();
  const [index, setIndex] = useState(0);
  const [tried, setTried] = useState<ReadonlySet<StepId>>(() => new Set());
  const [sketchLocal, setSketchLocal] = useState(false);

  const mine = items.filter((i) => i.url.startsWith(statementPath(statementRef)) && !i.failed);
  const witness = (user?.fullName || user?.email || 'CCR').trim();
  const serverSketch = Boolean(draft.dto?.hasSketch);
  const hasSketch = serverSketch || sketchLocal || mine.some((i) => i.kind === ACCIDENT_KIND.sketch);
  const issues = signIssues(draft.form, draft.masks, hasSketch, witness);
  const step = STEPS[index].id;
  const stepIssues = issuesByStep(issues)[step];

  return {
    statementRef, draft, flow, index, step, issues, stepIssues, witness, hasSketch, serverSketch,
    queuedPhotos: mine.filter((i) => i.kind === ACCIDENT_KIND.file).length,
    common: {
      form: draft.form, masks: draft.masks, set: draft.setSection, disabled: flow.busy,
      errorAt: errorLookup(stepIssues, tried.has(step) || step === 'review'),
    },
    markSketchSaved: () => setSketchLocal(true),
    go: (target) => setIndex(Math.max(0, STEPS.findIndex((s) => s.id === target))),
    next: () => {
      setTried((prev) => new Set(prev).add(step));
      setIndex((i) => Math.min(i + 1, STEPS.length - 1));
    },
    back: () => setIndex((i) => Math.max(0, i - 1)),
  };
}
