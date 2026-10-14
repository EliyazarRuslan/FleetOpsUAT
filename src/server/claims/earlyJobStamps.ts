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

/** A CCR change is proven only when BOTH pairs carry an e-mail and they differ. */
function movedToOtherCcr(a: StampedPair, b: StampedPair): boolean {
  const ea = norm(a.ccrEmail);
  const eb = norm(b.ccrEmail);
  return ea !== '' && eb !== '' && ea !== eb;
}

export function keepServerDepartStamps<T extends StampedPair>(incoming: readonly T[], stored: readonly StampedPair[]): T[] {
  return incoming.map((pair) => {
    const rest: Record<string, unknown> = { ...(pair as Record<string, unknown>) };
    delete rest.departedAt;
    delete rest.departedBy;
    delete rest.departReportedAt;
    const kept = stored.find((s) => s.seq !== undefined && s.seq === pair.seq && !movedToOtherCcr(s, pair));
    if (!kept?.departedAt) return rest as unknown as T;
    return {
      ...rest,
      departedAt: kept.departedAt,
      ...(kept.departedBy ? { departedBy: kept.departedBy } : {}),
      ...(kept.departReportedAt ? { departReportedAt: kept.departReportedAt } : {}),
    } as unknown as T;
  });
}
