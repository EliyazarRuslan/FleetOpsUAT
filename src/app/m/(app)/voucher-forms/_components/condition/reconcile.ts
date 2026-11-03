// Keep a check-in's local marks in step with the server's carried marks.
//
// The server carries every non-resolved check-out mark into the check-in as
// "Already there" (store.carry.ts), possibly under its own ids. A card that
// opened before the carry, or holds a stale phone draft, must adopt those
// marks — otherwise its next autosave omits them and the server deletes and
// re-creates them. Rules (server is the truth for WHICH carried marks exist;
// the phone is the truth for what the CCR changed):
//  - a local mark with the server mark's id stays (its local status wins —
//    e.g. the CCR ticked "Repaired") and is flagged as carried;
//  - a local mark citing the same baseline mark under another id takes the
//    server's id (status kept);
//  - a carried server mark the phone doesn't have is added as it is;
//  - a baseline mark nobody cites yet is added as "Already there";
//  - local NEW marks are never touched (unsynced edits).
import type { MarkView } from './markModel';

export interface CarriedSource {
  id: string;
  view: MarkView['view'];
  x: number;
  y: number;
  damageType: MarkView['damageType'];
  severity: MarkView['severity'];
  note: string;
  status: MarkView['status'];
  baselineMarkId?: string | null;
}

const asCarried = (m: CarriedSource, id: string, baselineMarkId: string, status: MarkView['status']): MarkView => ({
  id, view: m.view, x: m.x, y: m.y, damageType: m.damageType, severity: m.severity,
  note: m.note ?? '', status, baselineMarkId, fromBaseline: true,
});

function adoptServer(local: readonly MarkView[], carried: readonly CarriedSource[]) {
  const byId = new Map(carried.map((s) => [s.id, s]));
  const byBase = new Map(carried.map((s) => [s.baselineMarkId as string, s]));
  const used = new Set<string>();
  let changed = false;
  const marks = local.map((l) => {
    const same = byId.get(l.id);
    if (same) {
      used.add(same.id);
      if (l.fromBaseline && l.baselineMarkId === same.baselineMarkId) return l;
      changed = true;
      return { ...l, fromBaseline: true, baselineMarkId: same.baselineMarkId ?? null };
    }
    const twin = l.baselineMarkId ? byBase.get(l.baselineMarkId) : undefined;
    if (twin && !used.has(twin.id)) {
      used.add(twin.id);
      changed = true;
      return { ...l, id: twin.id, fromBaseline: true };
    }
    return l;
  });
  const added = carried.filter((s) => !used.has(s.id)).map((s) => asCarried(s, s.id, s.baselineMarkId as string, s.status));
  return { marks: added.length ? [...marks, ...added] : marks, changed: changed || added.length > 0 };
}

export function reconcileMarks(
  local: readonly MarkView[],
  serverMarks: readonly CarriedSource[],
  baselineMarks: readonly CarriedSource[],
  newId: () => string,
): readonly MarkView[] {
  const carried = serverMarks.filter((s) => s.baselineMarkId);
  const step = adoptServer(local, carried);
  const cited = new Set(step.marks.flatMap((m) => (m.baselineMarkId ? [m.baselineMarkId] : [])));
  const fresh = baselineMarks
    .filter((b) => b.status !== 'RESOLVED' && !cited.has(b.id))
    .map((b) => asCarried(b, newId(), b.id, 'PRE_EXISTING'));
  if (!step.changed && fresh.length === 0) return local;
  return [...step.marks, ...fresh];
}
