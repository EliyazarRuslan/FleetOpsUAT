'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { marksMissingPhotos } from '@/lib/vehicleCondition/schemas';
import type { DiagramType } from '@/lib/vehicleCondition/types';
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
}

/**
 * Diagram + mark sheet + undo, wired together. A freshly tapped mark that is
 * closed without Save (and without photos) is dropped — a stray tap never
 * leaves a pin behind.
 */
export default function ConditionMarksEditor({ diagramType, editor, readOnly = false }: ConditionMarksEditorProps) {
  const { marks, photos, missingPhotoIds } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The just-tapped mark until its first Save — read only in handlers.
  const unsavedId = useRef<string | null>(null);
  const [toast, setToast] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const selected = marks.marks.find((m) => m.id === selectedId) ?? null;
  const needsPhotoIds = useMemo(() => new Set(missingPhotoIds), [missingPhotoIds]);

  const close = () => {
    const fresh = unsavedId.current;
    if (fresh && fresh === selectedId && photos.forMark(fresh).length === 0) {
      marks.remove(fresh);
      setAnnouncement('Mark not kept.');
    }
    unsavedId.current = null;
    setSelectedId(null);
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
          const id = marks.add(view, x, y);
          unsavedId.current = id;
          setSelectedId(id);
        }}
        onSelect={setSelectedId}
        onMove={marks.move}
      />
      {!readOnly && (
        <MarkSheet
          mark={selected}
          number={selected ? (marks.numbers.get(selected.id) ?? marks.marks.length + 1) : 0}
          diagramType={diagramType}
          photos={selected ? photos.forMark(selected.id) : []}
          onAddPhotos={(id, picked) => void photos.add(id, picked)}
          onRemovePhoto={photos.remove}
          onSave={(id, patch) => {
            marks.update(id, patch);
            unsavedId.current = null;
            setSelectedId(null);
          }}
          onDelete={(id) => {
            const n = marks.numbers.get(id);
            marks.remove(id);
            unsavedId.current = null;
            setSelectedId(null);
            setToast(`Mark ${n} deleted`);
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
