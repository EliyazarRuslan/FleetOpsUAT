'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { MAX_VIEW_NAME, MAX_VIEWS, viewNameProblem } from '@/lib/tableViews/schema';
import type { UseTableViewsResult } from '@/hooks/useTableViews';
import type { NamedView } from '@/lib/tableViews/schema';

interface ViewActionsProps {
  views: UseTableViewsResult;
  onRequestDelete: () => void;
  /** Reset to Standard; the manager confirms first when there are unsaved changes. */
  onRequestReset: () => void;
}

interface SaveAsFormProps {
  views: UseTableViewsResult;
  inputId: string;
  canWrite: boolean;
  name: string;
  setName: (name: string) => void;
}

function SaveAsForm({ views, inputId, canWrite, name, setName }: SaveAsFormProps) {
  const atLimit = views.views.length >= MAX_VIEWS;
  const problem = name ? viewNameProblem(name, views.views) : null;
  const saveAs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || problem) return;
    if (await views.saveAsNew(name)) setName('');
  };
  return (
    <form onSubmit={saveAs} className="space-y-2">
      <Input
        label="Save as new view"
        id={inputId}
        inputSize="md"
        value={name}
        maxLength={MAX_VIEW_NAME}
        onChange={(e) => setName(e.target.value)}
        placeholder="View name"
        error={problem ?? undefined}
        hint={atLimit ? `You can keep up to ${MAX_VIEWS} saved views. Delete one first.` : undefined}
        disabled={!canWrite || atLimit}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!canWrite || atLimit || !name.trim() || !!problem}>
        Save as new view
      </Button>
    </form>
  );
}

interface ActiveViewManageProps {
  views: UseTableViewsResult;
  active: NamedView;
  inputId: string;
  canWrite: boolean;
  renameTo: string | null;
  setRenameTo: (name: string | null) => void;
  onRequestDelete: () => void;
}

function ActiveViewManage({ views, active, inputId, canWrite, renameTo, setRenameTo, onRequestDelete }: ActiveViewManageProps) {
  if (renameTo === null) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" disabled={!canWrite} onClick={() => setRenameTo(active.name)}>Rename</Button>
        <Button variant="danger" size="sm" disabled={!canWrite} onClick={onRequestDelete}>Delete</Button>
      </div>
    );
  }
  const problem = viewNameProblem(renameTo, views.views, active.id);
  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return;
    if (await views.renameView(active.id, renameTo)) setRenameTo(null);
  };
  return (
    <form onSubmit={rename} className="space-y-2">
      <Input
        label="New name"
        id={inputId}
        inputSize="md"
        value={renameTo}
        maxLength={MAX_VIEW_NAME}
        onChange={(e) => setRenameTo(e.target.value)}
        error={problem ?? undefined}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" size="sm" disabled={!canWrite || !!problem}>Save name</Button>
        <Button variant="ghost" size="sm" onClick={() => setRenameTo(null)}>Cancel</Button>
      </div>
    </form>
  );
}

/** Explicit persistence: Update, Save as new, Rename, Delete, Discard, Reset. Never auto-saves. */
export default function ViewActions({ views, onRequestDelete, onRequestReset }: ViewActionsProps) {
  const baseId = useId();
  // Drafts live here so they survive the active view briefly disappearing.
  const [newName, setNewName] = useState('');
  const [renameTo, setRenameTo] = useState<string | null>(null);
  const canWrite = views.status === 'ready' && !views.saving;
  const active = views.activeView;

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

      <SaveAsForm views={views} inputId={`${baseId}-new`} canWrite={canWrite} name={newName} setName={setNewName} />

      {active && (
        <ActiveViewManage
          views={views}
          active={active}
          inputId={`${baseId}-rename`}
          canWrite={canWrite}
          renameTo={renameTo}
          setRenameTo={setRenameTo}
          onRequestDelete={onRequestDelete}
        />
      )}
    </div>
  );
}
