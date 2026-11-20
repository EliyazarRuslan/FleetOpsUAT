// EV low-battery rule (product owner 2026-11-16). Pure and client-safe: the
// pricing engine and the phone's check-in notice both use it, so the rule has
// one copy. A battery reading outside 0–100 (or not a number) counts as unknown.

/** An EV is expected back with at least this charge. */
export const EV_RETURN_TARGET_PCT = 80;

const readingOrNull = (pct: number | null): number | null =>
  pct !== null && Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : null;

/** 80%, or the hand-out % when the vehicle went out below 80 (controller ruling). */
export function evReturnTargetPct(givenPct: number | null): number {
  const given = readingOrNull(givenPct);
  return given !== null && given < EV_RETURN_TARGET_PCT ? given : EV_RETURN_TARGET_PCT;
}

/** Battery % owed on return (target − returned); 0 when nothing is owed or the return is unknown. */
export function evShortfallPct(givenPct: number | null, returnedPct: number | null): number {
  const returned = readingOrNull(returnedPct);
  if (returned === null) return 0;
  const short = evReturnTargetPct(givenPct) - returned;
  return short > 0 ? short : 0;
}
