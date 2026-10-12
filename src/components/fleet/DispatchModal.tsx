'use client';

import { modalTitle } from '@/components/ui/dialogClose';
import ChoiceDialog, { type Choice } from './ChoiceDialog';

interface Props {
  vehicleNumber: string;
  onClose: () => void;
  onSelect: (urgency: 'URGENT' | 'NON_URGENT') => void;
  /** Flow name in the title — defaults to the fleet Non-Recovery dispatch. */
  flowLabel?: string;
}

const CHOICES: readonly Choice<'URGENT' | 'NON_URGENT'>[] = [
  {
    value: 'URGENT',
    label: 'Urgent',
    description: 'Create detailing job in the current time slot (or Wait List if the slot is full).',
    tone: 'danger',
    icon: <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>,
  },
  {
    value: 'NON_URGENT',
    label: 'Non-urgent',
    description: 'Needs appointment. Parks on the Wait List under Command Center.',
    tone: 'primary',
    icon: <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>,
  },
];

/** Non-Recovery dispatch: pick the urgency. */
export default function DispatchModal({ vehicleNumber, onClose, onSelect, flowLabel = 'Non-Recovery' }: Props) {
  return (
    <ChoiceDialog
      title={modalTitle(`Dispatch ${flowLabel.toLowerCase()}`, vehicleNumber)}
      description="Urgent drops into the nearest detailing slot; non-urgent parks on the Wait List for an appointment."
      choices={CHOICES}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}
