'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { cn } from '@/lib/utils';

import { useSettingsUnsavedGuard } from '../../_lib/settingsNavigation';
import { ErrorBanner, TableRowSkeleton } from '../skeletons';
import AddStepDialog from './AddStepDialog';
import StepEditor from './StepEditor';
import {
  type WorkflowProcess,
  type WorkflowStep,
  useDeleteStep,
  useProcessSteps,
  useUpdateProcess,
} from './useWorkflowAdmin';
import { withStagedPatch } from './stepStaging';
import { useStepDraft } from './useStepDraft';
import {
  PROCESS_STATE_LABEL,
  type ProcessState,
  processState,
  publishLabel,
  stateChanged,
  statePatch,
} from './workflowState';

interface ProcessConfigDrawerProps {
  /** The process being configured, or null when the drawer is closed. */
  process: WorkflowProcess | null;
  onClose: () => void;
}

type StepDraft = ReturnType<typeof useStepDraft>;

/**
 * Staged edits for one process: step changes plus the single Draft / Active
 * state. Nothing is sent until publish(); steps go first, and the state only
 * changes once every step saved.
 */
function useProcessDraft(process: WorkflowProcess | null) {
  const draft = useStepDraft(process?.id ?? 0);
  const updateProcess = useUpdateProcess();
  const [stagedState, setStagedState] = useState<ProcessState | null>(null);
  const [stateError, setStateError] = useState('');
  const savedState = process ? processState(process) : 'DRAFT';
  const stateDirty = process !== null && stateChanged(process, stagedState);
  const count = draft.count + (stateDirty ? 1 : 0);
  const resulting = stateDirty && stagedState ? stagedState : savedState;

  const publish = async () => {
    if (!process) return;
    setStateError('');
    const stepsOk = await draft.save();
    if (!stepsOk || !stateDirty || !stagedState) return;
    try {
      await updateProcess.mutateAsync({ id: process.id, patch: statePatch(stagedState) });
      setStagedState(null);
    } catch (e) {
      setStateError(e instanceof Error ? e.message : 'Failed to change the process state');
    }
  };

  const discard = () => {
    draft.discard();
    setStagedState(null);
    setStateError('');
  };

  const stage = (next: ProcessState) => setStagedState(next === savedState ? null : next);
  const saving = draft.saving || updateProcess.isPending;
  return { draft, count, resulting, stage, publish, discard, saving, error: draft.error || stateError };
}

/**
 * Per-process configuration drawer: the process state (Draft / Active), its
 * steps in sequence (assignee, routing, approval flag), add and remove.
 *
 * Everything except add/remove step is staged and goes out in one explicit
 * Save draft / Publish step; closing with unsaved edits asks first.
 * Mounted with `key={process.id}` by the parent so it remounts per process.
 */
export default function ProcessConfigDrawer({ process, onClose }: ProcessConfigDrawerProps) {
  const processId = process?.id ?? null;
  const { data: steps = [], isLoading, isError, refetch } = useProcessSteps(processId);
  const edits = useProcessDraft(process);
  const deleteStep = useDeleteStep(processId ?? 0);
  const [removeTarget, setRemoveTarget] = useState<WorkflowStep | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [adding, setAdding] = useState(false);
  useSettingsUnsavedGuard(edits.count > 0);

  const removeStep = (step: WorkflowStep) => {
    setRemoveTarget(null);
    setRemoveError('');
    deleteStep.mutate(step.id, {
      onSuccess: () => edits.draft.drop(step.id),
      onError: (e) => setRemoveError(e instanceof Error ? e.message : 'Failed to remove step'),
    });
  };

  return (
    <Modal
      open={process !== null}
      // While a confirm or the add-step dialog sits on top, Escape belongs to it.
      onClose={removeTarget || adding ? () => {} : onClose}
      variant="drawer"
      size="lg"
      title={process ? process.name : 'Configure process'}
      description={process ? `${process.objectType} · ${process.processKey} · rev ${process.revision}` : undefined}
      dirty={edits.count > 0}
      footer={<DrawerFooter edits={edits} />}
    >
      {process && (
        <div className="space-y-4">
          <StateToggle value={edits.resulting} disabled={edits.saving} onChange={edits.stage} />
          {isError && <ErrorBanner message="Failed to load steps" onRetry={() => refetch()} />}
          {removeError && <ErrorInlineAlert message={removeError} />}

          <StepsList
            steps={steps}
            isLoading={isLoading}
            draft={edits.draft}
            busy={edits.saving || deleteStep.isPending}
            onRemove={setRemoveTarget}
          />

          <Button variant="command" size="sm" onClick={() => setAdding(true)}>+ Add step</Button>
          {adding && (
            <AddStepDialog processId={process.id} existingSteps={steps} open onClose={() => setAdding(false)} />
          )}
        </div>
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) removeStep(removeTarget);
        }}
        variant="danger"
        title={`Remove step · ${removeTarget?.name ?? ''}`}
        description="The step is deleted right away and cannot be restored. Check any steps that route to it."
        confirmLabel="Remove step"
      />
    </Modal>
  );
}

type ProcessEdits = ReturnType<typeof useProcessDraft>;

/** The explicit save step: Discard + "Save draft (n)" / "Publish n changes". */
function DrawerFooter({ edits }: { edits: ProcessEdits }) {
  const nothing = edits.count === 0;
  return (
    <ModalFooter
      primaryLabel={nothing ? 'No changes' : publishLabel(edits.resulting, edits.count)}
      onPrimary={() => void edits.publish()}
      loading={edits.saving}
      disabled={nothing}
      secondary={
        nothing ? undefined : (
          <Button variant="ghost" size="sm" onClick={edits.discard} disabled={edits.saving}>Discard</Button>
        )
      }
      hint={edits.error ? <span className="text-[var(--status-danger-fg)]">{edits.error}</span> : edits.resulting === 'ACTIVE' ? 'Active processes route new work as soon as they are published.' : 'Draft processes never route new work.'}
    />
  );
}

/** The one state control: Draft or Active, staged until Save / Publish. */
function StateToggle({ value, disabled, onChange }: { value: ProcessState; disabled: boolean; onChange: (next: ProcessState) => void }) {
  const states: ProcessState[] = ['DRAFT', 'ACTIVE'];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span id="process-state-label" className="label-th">State</span>
      <div role="radiogroup" aria-labelledby="process-state-label" className="inline-flex rounded-lg border border-[var(--color-warm-border)] bg-surface-raised p-0.5">
        {states.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={value === s}
            disabled={disabled}
            onClick={() => onChange(s)}
            className={cn(
              'interactive touch-hit rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:text-disabled-fg',
              value === s
                ? s === 'ACTIVE' ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]' : 'bg-inverse text-on-inverse disabled:bg-disabled-bg disabled:inset-ring disabled:inset-ring-disabled-fg'
                : 'text-neutral-500 hover:text-ink',
            )}
          >
            {PROCESS_STATE_LABEL[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

function StepsList({
  steps,
  isLoading,
  draft,
  busy,
  onRemove,
}: {
  steps: WorkflowStep[];
  isLoading: boolean;
  draft: StepDraft;
  busy: boolean;
  onRemove: (step: WorkflowStep) => void;
}) {
  if (isLoading) {
    return (
      <div className="card overflow-hidden p-0" aria-busy="true" aria-label="Loading steps">
        {Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} cols={3} />)}
      </div>
    );
  }
  if (steps.length === 0) {
    return <EmptyState title="No steps configured" description="Use “Add step” to start defining this workflow." />;
  }
  return (
    <ul className="space-y-3">
      {[...steps]
        .sort((a, b) => a.sequence - b.sequence)
        .map((step) => (
          <StepEditor
            key={step.id}
            step={withStagedPatch(step, draft.staged)}
            steps={steps}
            busy={busy}
            onStage={(patch) => draft.stage(step, patch)}
            onRemove={() => onRemove(step)}
          />
        ))}
    </ul>
  );
}
