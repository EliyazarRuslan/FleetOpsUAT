/** A Farm-Out job's customer charges next to the subcon's cost, line by line —
 *  shown as "S$60.00 (S$50.00)", the bracket being the subcon's price. */

export interface CostLine {
  chargeType: string;
  description: string;
  cents: number;
}

export interface CostComparisonRow {
  key: string;
  description: string;
  /** null — the customer is not charged this line. */
  chargeCents: number | null;
  /** null — the subcon does not charge this line. */
  subconCents: number | null;
}

export interface CostComparison {
  rows: CostComparisonRow[];
  chargeTotalCents: number;
  subconTotalCents: number;
  marginCents: number;
}

/** Margin percentage: margin over the customer Total ("25.0%"). "—" when there is
 *  no Total to divide by. */
export function formatMarginPercent(marginCents: number, chargeTotalCents: number): string {
  if (chargeTotalCents <= 0) return '—';
  return `${((marginCents / chargeTotalCents) * 100).toFixed(1)}%`;
}

/** Pairs lines of the same charge type in order (1st base fare ↔ 1st base fare,
 *  2nd additional item ↔ 2nd additional item). Customer lines keep their order and
 *  description; a subcon line with no customer match is appended. */
export function compareCosts(charges: readonly CostLine[], subcon: readonly CostLine[]): CostComparison {
  const keyed = (lines: readonly CostLine[]) => {
    const seen = new Map<string, number>();
    return lines.map((line) => {
      const n = seen.get(line.chargeType) ?? 0;
      seen.set(line.chargeType, n + 1);
      return { key: `${line.chargeType}#${n}`, line };
    });
  };
  const subconByKey = new Map(keyed(subcon).map(({ key, line }) => [key, line]));
  const rows: CostComparisonRow[] = keyed(charges).map(({ key, line }) => {
    const match = subconByKey.get(key);
    subconByKey.delete(key);
    return { key, description: line.description, chargeCents: line.cents, subconCents: match?.cents ?? null };
  });
  for (const [key, line] of subconByKey) rows.push({ key, description: line.description, chargeCents: null, subconCents: line.cents });
  const sum = (lines: readonly CostLine[]) => lines.reduce((total, line) => total + line.cents, 0);
  const chargeTotalCents = sum(charges);
  const subconTotalCents = sum(subcon);
  return { rows, chargeTotalCents, subconTotalCents, marginCents: chargeTotalCents - subconTotalCents };
}
