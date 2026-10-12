'use client';

import { useState } from 'react';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { useMissingFields } from '@/components/ui/form/missingFields';
import { type WorkflowStep, useCreateStep } from './useWorkflowAdmin';

// Must match the server enum (src/app/api/workflow/admin/.../steps) + DB values.
const STEP_TYPES = [
  { value: 'START', label: 'Start' },
  { value: 'APPROVAL', label: 'Approval' },
  { value: 'TERMINAL', label: 'Terminal' },
];

const FORM_ID = 'workflow-add-step';

/**
 * Add a step to a process. Steps are created straight away (the server
 * assigns the id that routing refers to); the process stays in its current
 * state until the drawer's Save / Publish.
 */
export default function AddStepDialog({
  processId,
  existingSteps,
  open,
  onClose,
}: {
  processId: number;
  existingSteps: WorkflowStep[];
  open: boolean;
  onClose: () => void;
}) {
  const createStep = useCreateStep(processId);
  const [stepKey, setStepKey] = useState('');
  const [name, setName] = useState('');
  const [stepType, setStepType] = useState('APPROVAL');
  const nextSequence = existingSteps.reduce((max, s) => Math.max(max, s.sequence), 0) + 1;
  const missing = useMissingFields([
    { label: 'Step key', value: stepKey },
    { label: 'Name', value: name },
  ]);

  const submit = () => {
    if (missing.length > 0) return;
    createStep.mutate(
      { stepKey: stepKey.trim(), name: name.trim(), sequence: nextSequence, stepType },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal
      open={open}
      onClose={createStep.isPending ? () => {} : onClose}
      size="sm"
      title="Add step"
      description={`Becomes step ${nextSequence} of this process.`}
      dirty={!createStep.isPending && (stepKey.trim() !== '' || name.trim() !== '')}
      footer={
        <ModalFooter
          primaryLabel="Add step"
          form={FORM_ID}
          loading={createStep.isPending}
          disabled={missing.length > 0}
          primaryDescribedBy="add-step-hint"
          hint={<SubmitHint id="add-step-hint" missing={missing} />}
        />
      }
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form id={FORM_ID} onSubmit={(e) => { e.preventDefault(); submit(); }} className="grid gap-3">
        <Input id="new-step-key" label="Step key" required value={stepKey} onChange={(e) => setStepKey(e.target.value)} placeholder="e.g. cce_review" maxLength={100} />
        <Input id="new-step-name" label="Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CCE review" maxLength={120} />
        <Select id="new-step-type" label="Type" value={stepType} options={STEP_TYPES} onChange={(e) => setStepType(e.target.value)} />
        {createStep.isError && <ErrorInlineAlert message={createStep.error instanceof Error ? createStep.error.message : 'Failed to add step'} />}
      </form>
    </Modal>
  );
}
