'use client';

import { useState } from 'react';
import { countStagedSteps, stageStepPatch, type StagedSteps } from './stepStaging';
import { type StepPatch, type WorkflowStep, useUpdateStep } from './useWorkflowAdmin';

/**
 * Staged step edits for the workflow drawer: nothing is sent until save();
 * discard() drops everything. Steps whose PATCH fails stay staged for a retry.
 */
export function useStepDraft(processId: number) {
  const updateStep = useUpdateStep(processId);
  const [staged, setStaged] = useState<StagedSteps>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const stage = (step: WorkflowStep, patch: StepPatch) => setStaged((prev) => stageStepPatch(prev, step, patch));

  const drop = (stepId: number) =>
    setStaged((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => Number(id) !== stepId)));

  /** Sends every staged edit; resolves true when all of them saved. */
  const save = async (): Promise<boolean> => {
    setSaving(true);
    try {
      const entries = Object.entries(staged).map(([id, patch]) => [Number(id), patch] as const);
      const results = await Promise.allSettled(entries.map(([id, patch]) => updateStep.mutateAsync({ id, patch })));
      const savedIds = new Set(entries.flatMap(([id], i) => (results[i].status === 'fulfilled' ? [id] : [])));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      setStaged((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !savedIds.has(Number(id)))));
      setError(failed ? (failed.reason instanceof Error ? failed.reason.message : 'Failed to update step') : '');
      return !failed;
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setStaged({});
    setError('');
  };

  return { staged, count: countStagedSteps(staged), saving, error, stage, drop, save, discard };
}
