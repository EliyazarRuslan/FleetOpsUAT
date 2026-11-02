import type { QueryClient } from '@tanstack/react-query';
import { getPreference, putPreference } from '@/lib/userPreferences';
import {
  EMPTY_DOC, MAX_VIEWS, TableViewsError, parseTableViewsDoc, serializeTableViewsDoc, viewNameProblem,
  type NamedView, type ParsedDoc, type TableViewsDoc,
} from './schema';
import type { WorkingState } from './types';

const TABLE_ID_RE = /^[a-z0-9-]{1,80}$/;

/** `table-views:<tableId>` — never contains a user id (the route scopes by session). */
export function tableViewsPrefKey(tableId: string): string {
  if (!TABLE_ID_RE.test(tableId)) throw new Error(`Invalid table id: ${tableId}`);
  return `table-views:${tableId}`;
}

/** The user id is part of the key: the QueryClient is not cleared on logout. */
export function tableViewsQueryKey(userId: number, tableId: string) {
  return ['table-views', userId, tableId] as const;
}

export async function loadTableViews(tableId: string): Promise<ParsedDoc> {
  return parseTableViewsDoc(await getPreference(tableViewsPrefKey(tableId)));
}

export const NEWER_VERSION_MESSAGE = 'Saved views were created by a newer version. Refresh the page.';

export type DocOp = (doc: TableViewsDoc) => TableViewsDoc;

/** Tail of the pending writes per `userId|tableId` (module-level: one per tab). */
const writeLanes = new Map<string, Promise<void>>();

/**
 * Read-modify-write: fresh GET, apply `op` to what is stored now, serialize
 * with the size/uniqueness guards, PUT, then seed the cache with the result.
 * A concurrent change from another tab survives unless `op` touches it.
 */
export function mutateTableViews(
  qc: QueryClient, userId: number, tableId: string, op: DocOp,
): Promise<TableViewsDoc> {
  // Same-tab writes to one (user, table) doc run one at a time, so a write
  // never reads before the previous one has landed (e.g. the debounced
  // active-view pointer racing a Save as new view).
  const lane = `${userId}|${tableId}`;
  const previous = writeLanes.get(lane) ?? Promise.resolve();
  const run = previous.then(() => readModifyWrite(qc, userId, tableId, op));
  const settled = run.then(() => undefined, () => undefined);
  writeLanes.set(lane, settled);
  void settled.then(() => { if (writeLanes.get(lane) === settled) writeLanes.delete(lane); });
  return run;
}

async function readModifyWrite(
  qc: QueryClient, userId: number, tableId: string, op: DocOp,
): Promise<TableViewsDoc> {
  const queryKey = tableViewsQueryKey(userId, tableId);
  const fresh = await qc.fetchQuery({ queryKey, queryFn: () => loadTableViews(tableId), staleTime: 0 });
  if (fresh.kind === 'newer') throw new TableViewsError('newer', NEWER_VERSION_MESSAGE);
  const next = op(fresh.kind === 'ok' ? fresh.doc : EMPTY_DOC);
  const text = serializeTableViewsDoc(next);
  await putPreference(tableViewsPrefKey(tableId), JSON.parse(text) as unknown);
  const written: ParsedDoc = { kind: 'ok', doc: next, droppedViews: 0 };
  qc.setQueryData<ParsedDoc>(queryKey, () => written);
  return next;
}

// ── Pure document operations ─────────────────────────────────────────────

function viewBody(state: WorkingState): Pick<NamedView, 'columns' | 'sort' | 'filters'> {
  const filters = Object.fromEntries(Object.entries(state.filters).filter(([, v]) => v !== ''));
  return { columns: state.columns.map((c) => ({ ...c })), sort: state.sort, filters };
}

function requireView(doc: TableViewsDoc, id: string): NamedView {
  const view = doc.views.find((v) => v.id === id);
  if (!view) throw new TableViewsError('not-found', 'This view no longer exists. It may have been deleted in another tab.');
  return view;
}

export function opCreate(name: string, state: WorkingState, id: string, now: string): DocOp {
  return (doc) => {
    if (doc.views.length >= MAX_VIEWS) {
      throw new TableViewsError('limit', `You can keep up to ${MAX_VIEWS} saved views. Delete one first.`);
    }
    const problem = viewNameProblem(name, doc.views);
    if (problem) throw new TableViewsError('duplicate-name', problem);
    const view: NamedView = { id, name: name.trim(), ...viewBody(state), createdAt: now, updatedAt: now };
    return { ...doc, views: [...doc.views, view], activeViewId: id };
  };
}

export function opUpdate(id: string, state: WorkingState, now: string): DocOp {
  return (doc) => {
    requireView(doc, id);
    return { ...doc, views: doc.views.map((v) => (v.id === id ? { ...v, ...viewBody(state), updatedAt: now } : v)) };
  };
}

export function opRename(id: string, name: string, now: string): DocOp {
  return (doc) => {
    requireView(doc, id);
    const problem = viewNameProblem(name, doc.views, id);
    if (problem) throw new TableViewsError('duplicate-name', problem);
    return { ...doc, views: doc.views.map((v) => (v.id === id ? { ...v, name: name.trim(), updatedAt: now } : v)) };
  };
}

export function opDelete(id: string): DocOp {
  return (doc) => ({
    ...doc,
    views: doc.views.filter((v) => v.id !== id),
    activeViewId: doc.activeViewId === id ? null : doc.activeViewId,
  });
}

/** Pointer only; a vanished target means Standard. */
export function opSetActive(id: string | null): DocOp {
  return (doc) => ({ ...doc, activeViewId: id !== null && doc.views.some((v) => v.id === id) ? id : null });
}
