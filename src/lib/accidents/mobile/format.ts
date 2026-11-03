/**
 * Small formatting helpers for the SAS capture screens. Times are Singapore
 * wall time (SGT, UTC+8, no DST) — the convention everywhere in FleetOps.
 */
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

/** ISO instant → `yyyy-mm-ddThh:mm` for a datetime-local input, in SGT. */
export function toSgtInput(iso: string | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  return new Date(t + SGT_OFFSET_MS).toISOString().slice(0, 16);
}

/** datetime-local value (read as SGT) → ISO with a +08:00 offset, or '' when incomplete. */
export function fromSgtInput(value: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+08:00` : '';
}

/** Now, as the SAS stores it. */
export function nowSgtIso(now: Date = new Date()): string {
  return `${toSgtInput(now.toISOString())}:00+08:00`;
}

/** A new repeating-card id (unique within the statement; never an index). */
export function newPersonId(prefix: string, existing: ReadonlyArray<{ id: string }>): string {
  const used = new Set(existing.map((p) => p.id));
  for (let n = existing.length + 1; ; n += 1) {
    const id = `${prefix}${n}`;
    if (!used.has(id)) return id;
  }
}
