'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { marksMissingPhotos } from '@/lib/vehicleCondition/schemas';
import type { ConditionRole, DiagramType } from '@/lib/vehicleCondition/types';
import DiagramCanvas from './DiagramCanvas';
import MarkSheet from './MarkSheet';
import UndoToast from './UndoToast';
import type { MarkView } from './markModel';
import { useConditionMarks } from './useConditionMarks';
import { useMarkPhotos, type MarkPhoto } from './useMarkPhotos';

/**
 * Marks + photos for one condition, with the Major-needs-a-photo gap worked
 * out — the section integration owns this so it can autosave `marks` and gate
 * signing on `missingPhotoIds`.
 */
export function useConditionEditor(opts: { conditionId: string; initialMarks: readonly MarkView[]; initialPhotos?: readonly MarkPhoto[] }) {
  const marks = useConditionMarks(opts.initialMarks);
  const photos = useMarkPhotos({ conditionId: opts.conditionId, initial: opts.initialPhotos });
  const missingPhotoIds = useMemo(
    () => marksMissingPhotos(marks.marks, photos.photoMarkIds),
    [marks.marks, photos.photoMarkIds],
  );
  return { marks, photos, missingPhotoIds };
}

export type ConditionEditorState = ReturnType<typeof useConditionEditor>;

interface ConditionMarksEditorProps {
  diagramType: DiagramType;
  editor: ConditionEditorState;
  readOnly?: boolean;
  /** The leg's role, for the carried-mark wording in the sheet. */
  role?: ConditionRole;
  /** The role of the record the carried marks came from (the baseline's), when there is one. */
  carriedRole?: ConditionRole;
}

/**
 * Diagram + mark sheet + undo, wired together. A freshly tapped mark that is
 * closed without Save (and without photos) is dropped — a stray tap never
 * leaves a pin behind.
 */
export default function ConditionMarksEditor({ diagramType, editor, readOnly = false, role, carriedRole }: ConditionMarksEditorProps) {
  const { marks, photos, missingPhotoIds } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The just-tapped mark until its first Save — read only in handlers.
  const unsavedId = useRef<string | null>(null);
  const [toast, setToast] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const selected = marks.marks.find((m) => m.id === selectedId) ?? null;
  const needsPhotoIds = useMemo(() => new Set(missingPhotoIds), [missingPhotoIds]);

  // Where focus goes back to when the sheet closes (the pin, list row or Add button that opened it).
  const opener = useRef<HTMLElement | null>(null);
  const rememberOpener = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };
  /** After the sheet unmounts (and the background is no longer inert): the saved pin, else the opener. */
  const returnFocus = (pinId?: string) => {
    setTimeout(() => {
      const pin = pinId ? document.querySelector<HTMLElement>(`[data-pin="${CSS.escape(pinId)}"]`) : null;
      const target = pin ?? (opener.current?.isConnected ? opener.current : null);
      target?.focus();
    }, 0);
  };

  const close = () => {
    const fresh = unsavedId.current;
    if (fresh && fresh === selectedId && photos.forMark(fresh).length === 0) {
      marks.remove(fresh);
      setAnnouncement('Mark not kept.');
    }
    unsavedId.current = null;
    setSelectedId(null);
    returnFocus();
  };
  const expire = useCallback(() => setToast(''), []);

  return (
    <>
      <DiagramCanvas
        diagramType={diagramType}
        marks={marks.marks}
        selectedId={selectedId}
        readOnly={readOnly}
        needsPhotoIds={needsPhotoIds}
        announcement={announcement}
        onAddAt={(view, x, y) => {
          rememberOpener();
          const id = marks.add(view, x, y);
          unsavedId.current = id;
          setSelectedId(id);
        }}
        onSelect={(id) => {
          rememberOpener();
          setSelectedId(id);
        }}
        onMove={marks.move}
      />
      {!readOnly && (
        <MarkSheet
          mark={selected}
          number={selected ? (marks.numbers.get(selected.id) ?? marks.marks.length + 1) : 0}
          diagramType={diagramType}
          role={role}
          carriedRole={carriedRole}
          photos={selected ? photos.forMark(selected.id) : []}
          onAddPhotos={(id, picked) => void photos.add(id, picked)}
          onRemovePhoto={photos.remove}
          onSave={(id, patch) => {
            marks.update(id, patch);
            unsavedId.current = null;
            setSelectedId(null);
            returnFocus(id);
          }}
          onDelete={(id) => {
            const n = marks.numbers.get(id);
            marks.remove(id);
            unsavedId.current = null;
            setSelectedId(null);
            setToast(`Mark ${n} deleted`);
            returnFocus();
            setAnnouncement(`Mark ${n} deleted.`);
          }}
          onClose={close}
        />
      )}
      <UndoToast
        message={toast}
        onExpire={expire}
        onUndo={() => {
          marks.undo();
          setToast('');
          setAnnouncement('Mark restored.');
        }}
      />
    </>
  );
}
