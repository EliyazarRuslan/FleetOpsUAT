'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { MAX_VIEW_NAME, MAX_VIEWS, viewNameProblem } from '@/lib/tableViews/schema';
import type { UseTableViewsResult } from '@/hooks/useTableViews';

interface ViewActionsProps {
  views: UseTableViewsResult;
  onRequestDelete: () => void;
  /** Reset to Standard; the manager confirms first when there are unsaved changes. */
  onRequestReset: () => void;
}

/** Explicit persistence: Update, Save as new, Rename, Delete, Discard, Reset. Never auto-saves. */
export default function ViewActions({ views, onRequestDelete, onRequestReset }: ViewActionsProps) {
  const baseId = useId();
  const [newName, setNewName] = useState('');
  const [renameTo, setRenameTo] = useState<string | null>(null);
  const canWrite = views.status === 'ready' && !views.saving;
  const active = views.activeView;
  const atLimit = views.views.length >= MAX_VIEWS;
  const newProblem = newName ? viewNameProblem(newName, views.views) : null;
  const renameProblem = renameTo !== null && active ? viewNameProblem(renameTo, views.views, active.id) : null;

  const saveAs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || newProblem) return;
    if (await views.saveAsNew(newName)) setNewName('');
  };
  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || renameTo === null || renameProblem) return;
    if (await views.renameView(active.id, renameTo)) setRenameTo(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {active && (
          <Button variant="primary" size="sm" disabled={!canWrite || !views.isDirty} onClick={() => { void views.updateActiveView(); }}>
            {`Update "${active.name}"`}
          </Button>
        )}
        {views.isDirty && (
          <Button variant="secondary" size="sm" disabled={views.saving} onClick={views.discardChanges}>Discard changes</Button>
        )}
        <Button variant="ghost" size="sm" disabled={views.saving} onClick={onRequestReset}>Reset to Standard</Button>
      </div>

      <form onSubmit={saveAs} className="space-y-2">
        <Input
          label="Save as new view"
          id={`${baseId}-new`}
          inputSize="md"
          value={newName}
          maxLength={MAX_VIEW_NAME}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="View name"
          error={newProblem ?? undefined}
          hint={atLimit ? `You can keep up to ${MAX_VIEWS} saved views. Delete one first.` : undefined}
          disabled={!canWrite || atLimit}
        />
        <Button type="submit" variant="secondary" size="sm" disabled={!canWrite || atLimit || !newName.trim() || !!newProblem}>
          Save as new view
        </Button>
      </form>

      {active && (
        renameTo === null ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" disabled={!canWrite} onClick={() => setRenameTo(active.name)}>Rename</Button>
            <Button variant="danger" size="sm" disabled={!canWrite} onClick={onRequestDelete}>Delete</Button>
          </div>
        ) : (
          <form onSubmit={rename} className="space-y-2">
            <Input
              label="New name"
              id={`${baseId}-rename`}
              inputSize="md"
              value={renameTo}
              maxLength={MAX_VIEW_NAME}
              onChange={(e) => setRenameTo(e.target.value)}
              error={renameProblem ?? undefined}
            />
            <div className="flex gap-2">
              <Button type="submit" variant="secondary" size="sm" disabled={!canWrite || !!renameProblem}>Save name</Button>
              <Button variant="ghost" size="sm" onClick={() => setRenameTo(null)}>Cancel</Button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
