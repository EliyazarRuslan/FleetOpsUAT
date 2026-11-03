import type { StepPatch, WorkflowStep } from './useWorkflowAdmin';

/** Unsaved step edits keyed by step id. Never mutated in place. */
export type StagedSteps = Readonly<Record<number, StepPatch>>;

/** Merge `patch` into the step's staged edits; fields equal to the saved step drop out. */
export function stageStepPatch(staged: StagedSteps, step: WorkflowStep, patch: StepPatch): StagedSteps {
  const merged: StepPatch = { ...(staged[step.id] ?? {}), ...patch };
  const changed = Object.fromEntries(
    Object.entries(merged).filter(([field, value]) => step[field as keyof WorkflowStep] !== value),
  ) as StepPatch;
  const rest = Object.fromEntries(Object.entries(staged).filter(([id]) => Number(id) !== step.id));
  return Object.keys(changed).length > 0 ? { ...rest, [step.id]: changed } : rest;
}

/** Number of staged field edits across every step. */
export function countStagedSteps(staged: StagedSteps): number {
  return Object.values(staged).reduce((n, patch) => n + Object.keys(patch).length, 0);
}

/** The step as it will look once saved. */
export function withStagedPatch(step: WorkflowStep, staged: StagedSteps): WorkflowStep {
  const patch = staged[step.id];
  return patch ? { ...step, ...patch } : step;
}
