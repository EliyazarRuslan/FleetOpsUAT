'use client';

import Button from '@/components/ui/Button';
import { errorMessage } from './workshopJobs';

interface UpdateStatusProps {
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onDiscard: () => void;
}

/** Saving / saved / failed feedback for inline workshop job edits. */
export default function UpdateStatus({ isPending, isSuccess, isError, error, onRetry, onDiscard }: UpdateStatusProps) {
  if (isPending) return <p role="status" className="text-sm">Saving workshop change…</p>;
  if (isSuccess) return <p role="status" className="text-sm text-[var(--status-success-fg)]">Workshop change saved.</p>;
  if (!isError) return null;
  return (
    <div role="alert" className="card p-4 text-sm text-[var(--status-danger-fg)]">
      <p>Change not saved: {errorMessage(error, 'Please retry')}. Your attempted change is retained.</p>
      <div className="mt-2 flex gap-2">
        <Button onClick={onRetry}>Retry save</Button>
        <Button variant="outline" onClick={onDiscard}>Discard attempted change</Button>
      </div>
    </div>
  );
}
