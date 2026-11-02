import { z } from 'zod';

/**
 * Saved table views — one versioned JSON document per (user, table), stored in
 * fc_user_preferences under `table-views:<tableId>`. Display preferences only;
 * the user id is taken from the session by /api/user-preferences.
 */

export const TABLE_VIEWS_VERSION = 1 as const;
export const MAX_VIEWS = 12;
/** Also the number of static `.fc-cw-N` classes in table-views.css. */
export const MAX_COLUMNS = 40;
/** Client pre-flight; the route's hard cap is 64,000 characters. */
export const MAX_DOC_CHARS = 48_000;
/** Hard bounds in px for any column; a column's own min/max narrow them. */
export const ABS_MIN_WIDTH = 48;
export const ABS_MAX_WIDTH = 1200;
export const MAX_VIEW_NAME = 40;

/** Safe as a CSS custom-property / class suffix and as a JSON key. */
export const columnKeySchema = z.string().min(1).max(48).regex(/^[A-Za-z0-9_-]+$/);

export const viewColumnSchema = z.object({
  key: columnKeySchema,
  visible: z.boolean(),
  width: z.number().int().min(ABS_MIN_WIDTH).max(ABS_MAX_WIDTH).optional(),
});

export const viewSortSchema = z.object({
  key: columnKeySchema,
  dir: z.enum(['asc', 'desc']),
}).nullable();

/** Filter values are strings only; per-table validators narrow them on restore. */
export const viewFiltersSchema = z.record(z.string().min(1).max(32), z.string().max(100));

export const namedViewSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(MAX_VIEW_NAME),
  columns: z.array(viewColumnSchema).max(MAX_COLUMNS),
  sort: viewSortSchema,
  filters: viewFiltersSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const tableViewsDocSchema = z.object({
  v: z.literal(TABLE_VIEWS_VERSION),
  views: z.array(namedViewSchema).max(MAX_VIEWS),
  /** null = Standard view. */
  activeViewId: z.uuid().nullable(),
});

export type NamedView = z.infer<typeof namedViewSchema>;
export type TableViewsDoc = z.infer<typeof tableViewsDocSchema>;
export type ViewColumn = z.infer<typeof viewColumnSchema>;
export type ViewSort = z.infer<typeof viewSortSchema>;

export const EMPTY_DOC: TableViewsDoc = { v: TABLE_VIEWS_VERSION, views: [], activeViewId: null };

export type ParsedDoc =
  | { kind: 'ok'; doc: TableViewsDoc; droppedViews: number }
  /** Written by a newer deploy: read-only, never overwrite. */
  | { kind: 'newer'; version: number }
  /** null / unreadable / wrong shape: start from EMPTY_DOC. */
  | { kind: 'empty' };

export type TableViewsErrorCode = 'too-large' | 'limit' | 'invalid' | 'duplicate-name' | 'newer' | 'not-found';

export class TableViewsError extends Error {
  readonly code: TableViewsErrorCode;
  constructor(code: TableViewsErrorCode, message: string) {
    super(message);
    this.name = 'TableViewsError';
    this.code = code;
  }
}

const RESERVED_NAMES = new Set(['standard', 'standard view']);

const nameKey = (name: string) => name.trim().toLowerCase();

/** Lenient: an invalid view is dropped (counted), the rest survive. Never throws. */
export function parseTableViewsDoc(raw: unknown): ParsedDoc {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'empty' };
  const record = raw as Record<string, unknown>;
  if (typeof record.v === 'number' && Number.isInteger(record.v) && record.v > TABLE_VIEWS_VERSION) {
    return { kind: 'newer', version: record.v };
  }
  if (record.v !== TABLE_VIEWS_VERSION || !Array.isArray(record.views)) return { kind: 'empty' };

  const views: NamedView[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  let dropped = 0;
  for (const candidate of record.views) {
    const parsed = namedViewSchema.safeParse(candidate);
    const ok = parsed.success
      && views.length < MAX_VIEWS
      && !ids.has(parsed.data.id)
      && !names.has(nameKey(parsed.data.name))
      && !RESERVED_NAMES.has(nameKey(parsed.data.name));
    if (!ok) { dropped += 1; continue; }
    ids.add(parsed.data.id);
    names.add(nameKey(parsed.data.name));
    views.push(parsed.data);
  }
  const active = typeof record.activeViewId === 'string' && ids.has(record.activeViewId) ? record.activeViewId : null;
  return { kind: 'ok', doc: { v: TABLE_VIEWS_VERSION, views, activeViewId: active }, droppedViews: dropped };
}

/** null when the name is acceptable, else a user-facing reason. */
export function viewNameProblem(name: string, views: readonly NamedView[], exceptId?: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Enter a name.';
  if (trimmed.length > MAX_VIEW_NAME) return `Use ${MAX_VIEW_NAME} characters or fewer.`;
  if (RESERVED_NAMES.has(nameKey(trimmed))) return '"Standard" is reserved.';
  if (views.some((v) => v.id !== exceptId && nameKey(v.name) === nameKey(trimmed))) return 'A view with this name already exists.';
  return null;
}

/** Strict serialization with uniqueness and size guards. Throws TableViewsError. */
export function serializeTableViewsDoc(doc: TableViewsDoc): string {
  if (doc.views.length > MAX_VIEWS) {
    throw new TableViewsError('limit', `You can keep up to ${MAX_VIEWS} saved views. Delete one first.`);
  }
  const parsed = tableViewsDocSchema.safeParse(doc);
  if (!parsed.success) throw new TableViewsError('invalid', 'This view could not be saved.');
  const ids = new Set(parsed.data.views.map((v) => v.id));
  const names = new Set(parsed.data.views.map((v) => nameKey(v.name)));
  if (ids.size !== parsed.data.views.length || names.size !== parsed.data.views.length) {
    throw new TableViewsError('duplicate-name', 'A view with this name already exists.');
  }
  const text = JSON.stringify(parsed.data);
  if (text.length > MAX_DOC_CHARS) {
    throw new TableViewsError('too-large', 'You have too many saved views. Delete one first.');
  }
  return text;
}
