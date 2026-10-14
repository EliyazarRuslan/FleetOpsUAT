// The Depart stamp is server-owned: only POST /api/mobile/assignments/[id]/depart
// writes departedAt / departedBy / departReportedAt. Planner saves carry whole
// pair arrays, so every save re-applies the stored stamps and ignores whatever
// the client sent. A visit moved to another CCR starts empty (R5).
interface StampedPair {
  seq?: number;
  ccr?: string;
  ccrEmail?: string;
  departedAt?: string;
  departedBy?: string;
  departReportedAt?: string;
}

const norm = (v: string | undefined): string => (v ?? '').trim().toLowerCase();

function sameCcr(a: StampedPair, b: StampedPair): boolean {
  const ea = norm(a.ccrEmail);
  const eb = norm(b.ccrEmail);
  return ea || eb ? ea === eb : norm(a.ccr) === norm(b.ccr);
}

export function keepServerDepartStamps<T extends StampedPair>(incoming: readonly T[], stored: readonly StampedPair[]): T[] {
  return incoming.map((pair) => {
    const { departedAt: _a, departedBy: _b, departReportedAt: _c, ...rest } = pair;
    const kept = stored.find((s) => s.seq !== undefined && s.seq === pair.seq && sameCcr(s, pair));
    if (!kept?.departedAt) return rest as unknown as T;
    return {
      ...rest,
      departedAt: kept.departedAt,
      ...(kept.departedBy ? { departedBy: kept.departedBy } : {}),
      ...(kept.departReportedAt ? { departReportedAt: kept.departReportedAt } : {}),
    } as unknown as T;
  });
}
