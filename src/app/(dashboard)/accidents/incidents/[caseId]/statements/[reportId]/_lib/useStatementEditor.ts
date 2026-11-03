'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { issuesByStep, signIssues, STEPS, type Issue, type StepId } from '@/lib/accidents/mobile/steps';
import { useCurrentUserName } from '@/app/(dashboard)/command-center/_lib/useCurrentUserName';
import { errorLookup, type StepProps } from '@/app/m/(app)/accidents/_components/stepProps';
import { isLocked, mergeIssues } from './editorModel';
import { useWebDraft, type WebDraft } from './useWebDraft';
import { useWebSignFlow, type WebSignFlow } from './useWebSignFlow';

export interface StatementEditor {
  caseId: string;
  reportId: string;
  draft: WebDraft;
  flow: WebSignFlow;
  index: number;
  step: StepId;
  issues: Issue[];
  byStep: Record<StepId, Issue[]>;
  common: StepProps;
  witness: string;
  /** Signed / void / signed here — nothing edits. */
  locked: boolean;
  /** The user lacks accidents:report-create (server enforces anyway). */
  viewOnly: boolean;
  hasSketch: boolean;
  markSketchSaved: () => void;
  go: (step: StepId) => void;
  next: () => void;
  back: () => void;
}

/** Everything the office SAS editor derives: step position, completeness, lock state. */
export function useStatementEditor(caseId: string, reportId: string): StatementEditor {
  const draft = useWebDraft(caseId, reportId);
  const flow = useWebSignFlow(caseId, reportId, draft);
  const canFill = useModulePermissions('accidents').canDo('report-create');
  const witness = useCurrentUserName() || 'the signed-in user';
  const [index, setIndex] = useState(0);
  const [tried, setTried] = useState<ReadonlySet<StepId>>(() => new Set());
  const [sketchSaved, setSketchSaved] = useState(false);

  const locked = isLocked(draft.dto?.status, flow.outcome !== null);
  const hasSketch = Boolean(draft.dto?.hasSketch) || sketchSaved;
  const issues = mergeIssues(signIssues(draft.form, draft.masks, hasSketch, witness), flow.issues);
  const byStep = issuesByStep(issues);
  const step = STEPS[index].id;
  const showErrors = tried.has(step) || step === 'review' || flow.issues.length > 0;

  return {
    caseId, reportId, draft, flow, index, step, issues, byStep, witness, locked, hasSketch,
    viewOnly: !canFill,
    common: {
      form: draft.form, masks: draft.masks, set: draft.setSection,
      disabled: locked || !canFill || flow.busy || draft.save.state === 'conflict',
      errorAt: errorLookup(byStep[step], showErrors),
    },
    markSketchSaved: () => setSketchSaved(true),
    go: (target) => setIndex(Math.max(0, STEPS.findIndex((s) => s.id === target))),
    next: () => {
      setTried((prev) => new Set(prev).add(step));
      setIndex((i) => Math.min(i + 1, STEPS.length - 1));
    },
    back: () => setIndex((i) => Math.max(0, i - 1)),
  };
}
