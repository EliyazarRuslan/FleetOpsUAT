'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { incidentApi, incidentKeys } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import type { WebDraft } from './useWebDraft';

export type SketchMode = 'DRAWN' | 'PHOTO';
export type StatementFileKind = 'PHOTO' | 'IC_DL' | 'INSURANCE_CERT' | 'POLICE_REPORT' | 'COMPANY_STAMP' | 'OTHER';

const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Save the sketch (drawn PNG or photo) in line with autosaves — it bumps the revision. */
export function useSketchUpload(caseId: string, reportId: string, draft: Pick<WebDraft, 'inLine'>, onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);
  async function send(file: Blob, mode: SketchMode) {
    setBusy(true);
    setMessage('');
    try {
      const body = new FormData();
      body.append('file', file, mode === 'DRAWN' ? 'sketch.png' : (file as File).name || 'sketch.jpg');
      body.append('mode', mode);
      await draft.inLine(() => incidentApi.uploadSketch(caseId, reportId, body));
      setVersion((v) => v + 1);
      onSaved();
      setMessage('Sketch saved.');
    } catch (error) {
      setMessage(errorText(error, "Couldn't save the sketch."));
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, version, send };
}

/** Page-2 checklist files: add (one request per file) and remove, then refresh the statement. */
export function useStatementFiles(caseId: string, reportId: string) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<StatementFileKind | 'remove' | null>(null);
  const [message, setMessage] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: incidentKeys.statement(caseId, reportId) });

  async function add(kind: StatementFileKind, list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    setBusy(kind);
    setMessage('');
    try {
      await Promise.all(files.map((file) => {
        const body = new FormData();
        body.append('file', file, file.name || 'photo.jpg');
        body.append('kind', kind);
        return incidentApi.uploadStatementFile(caseId, reportId, body);
      }));
      setMessage(files.length === 1 ? 'File added.' : `${files.length} files added.`);
    } catch (error) {
      setMessage(errorText(error, "Couldn't add the file."));
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  async function remove(id: string) {
    setBusy('remove');
    setMessage('');
    try {
      await incidentApi.removeStatementFile(caseId, reportId, id);
      setMessage('File removed.');
      await refresh();
    } catch (error) {
      setMessage(errorText(error, "Couldn't remove the file."));
    } finally {
      setBusy(null);
    }
  }

  return { busy, message, add, remove };
}
