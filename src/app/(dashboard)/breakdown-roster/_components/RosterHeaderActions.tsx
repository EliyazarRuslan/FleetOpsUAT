'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { GenerateForm } from '../_lib/rosterGrid.helpers';
import { useGenerateSeed } from '../_lib/useGenerateSeed';
import type { RosterEditor } from '../_lib/useRosterEditor';
import { useRosterMonth } from '../_lib/useRosterMonth';
import GenerateMonthDialog from './GenerateMonthDialog';

interface Props {
  month: string;
  editor: RosterEditor;
  canEdit: boolean;
  canGenerate: boolean;
}

const FINISH_EDITING = 'Save or cancel your roster edits first';

function GenerateControls({ month, editing }: { month: string; editing: boolean }) {
  const { data } = useRosterMonth(month);
  const [seed, setSeed] = useState<GenerateForm | null>(null);
  const { openBlank, copyFromPrevious, copying } = useGenerateSeed(month, setSeed);
  return (
    <>
      <Button
        variant="command"
        size="sm"
        onClick={() => { void copyFromPrevious(); }}
        loading={copying}
        disabled={editing}
        title={editing ? FINISH_EDITING : "Continue last month's rotation into this month"}
      >
        Copy rotation from previous month
      </Button>
      <Button variant="command" size="sm" onClick={openBlank} disabled={editing} title={editing ? FINISH_EDITING : undefined}>
        Generate month
      </Button>
      {seed && <GenerateMonthDialog month={month} seed={seed} crew={data?.crew ?? []} onClose={() => setSeed(null)} />}
    </>
  );
}

function EditControls({ month, editor }: { month: string; editor: RosterEditor }) {
  const { data } = useRosterMonth(month);
  const [confirming, setConfirming] = useState(false);
  if (!editor.editing) {
    return <Button size="sm" onClick={editor.start} disabled={!data}>Edit roster</Button>;
  }
  const cancel = () => (editor.dirty ? setConfirming(true) : editor.discard());
  return (
    <>
      <Button variant="command" size="sm" onClick={cancel} disabled={editor.saving}>Cancel</Button>
      <Button
        size="sm"
        onClick={editor.submit}
        loading={editor.saving}
        disabled={!editor.dirty || editor.conflicts.length > 0}
        title={editor.conflicts.length > 0 ? 'Fix the days where one person holds two slots' : undefined}
      >
        Save changes
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); editor.discard(); }}
        title="Discard roster changes?"
        description={`${editor.count} unsaved change${editor.count === 1 ? '' : 's'} will be lost.`}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="warning"
      />
    </>
  );
}

/** PageHeader actions on the Roster tab: rotation tools, then Edit roster / Cancel + Save. */
export default function RosterHeaderActions({ month, editor, canEdit, canGenerate }: Props) {
  return (
    <>
      {canGenerate && <GenerateControls month={month} editing={editor.editing} />}
      {canEdit && <EditControls month={month} editor={editor} />}
    </>
  );
}
