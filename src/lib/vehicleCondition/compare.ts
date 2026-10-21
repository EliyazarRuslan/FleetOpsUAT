// Pure baseline diff (spec 2026-10-21 §6.2). No I/O.
import { FUEL_LEVELS, EV_LEVELS } from '@/lib/vehicleVouchers/types';
import type { DamageType, DiagramView, EnergyKind, MarkStatus, Severity } from './types';

export interface CompareMark {
  id: string;
  view: DiagramView;
  x: number;
  y: number;
  damageType: DamageType;
  severity: Severity;
  status: MarkStatus;
  baselineMarkId?: string | null;
}

export interface CompareSide {
  odometerKm: number | null;
  energy: EnergyKind | null;
  fuelEighths: number | null;
  batteryPct: number | null;
  marks: CompareMark[];
}

export interface CompareInput {
  baseline: CompareSide | null;
  current: CompareSide;
}

export interface CompareResult {
  newMarks: { minor: number; major: number };
  preExisting: number;
  resolved: number;
  /** Baseline marks with no counterpart in the current condition at all. */
  carriedOver: number;
  /** null when an odometer reading is missing or went backwards. */
  kmDriven: number | null;
  odometerWentBackwards: boolean;
  /** Positive = less fuel now than baseline; null if energy differs or is missing. */
  fuelShortfallEighths: number | null;
  /** Positive = battery dropped; null if energy differs or is missing. */
  evDropPct: number | null;
}

/** Max euclidean distance (normalised diagram units) for two marks to be the same damage. */
export const MATCH_DISTANCE = 0.06;

/**
 * Maps current mark id -> baseline mark id. An explicit baselineMarkId wins;
 * the rest match by same view + same damage type within MATCH_DISTANCE,
 * greedily by ascending distance, each baseline mark used at most once.
 */
export function matchBaselineMarks(baseline: CompareMark[], current: CompareMark[]): Map<string, string> {
  const result = new Map<string, string>();
  const usedBaseline = new Set<string>();
  const baselineIds = new Set(baseline.map((b) => b.id));

  for (const c of current) {
    const ref = c.baselineMarkId;
    if (ref && baselineIds.has(ref) && !usedBaseline.has(ref)) {
      result.set(c.id, ref);
      usedBaseline.add(ref);
    }
  }

  const candidates: { cId: string; bId: string; dist: number }[] = [];
  for (const c of current) {
    if (result.has(c.id)) continue;
    for (const b of baseline) {
      if (usedBaseline.has(b.id) || b.view !== c.view || b.damageType !== c.damageType) continue;
      const dist = Math.hypot(b.x - c.x, b.y - c.y);
      if (dist <= MATCH_DISTANCE) candidates.push({ cId: c.id, bId: b.id, dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);
  for (const { cId, bId } of candidates) {
    if (result.has(cId) || usedBaseline.has(bId)) continue;
    result.set(cId, bId);
    usedBaseline.add(bId);
  }
  return result;
}

export function compareConditions({ baseline, current }: CompareInput): CompareResult {
  const matches = matchBaselineMarks(baseline?.marks ?? [], current.marks);
  let minor = 0;
  let major = 0;
  let preExisting = 0;
  let resolved = 0;
  for (const m of current.marks) {
    if (matches.has(m.id)) {
      if (m.status === 'RESOLVED') resolved += 1;
      else preExisting += 1;
    } else if (m.status !== 'RESOLVED') {
      if (m.severity === 'MAJOR') major += 1;
      else minor += 1;
    }
  }
  const carriedOver = baseline ? baseline.marks.length - new Set(matches.values()).size : 0;

  const hasKm = baseline?.odometerKm != null && current.odometerKm != null;
  const rawKm = hasKm ? current.odometerKm! - baseline!.odometerKm! : null;
  const odometerWentBackwards = rawKm !== null && rawKm < 0;
  const kmDriven = rawKm !== null && rawKm >= 0 ? rawKm : null;

  const fuelShortfallEighths =
    baseline?.energy === 'FUEL' && current.energy === 'FUEL' && baseline.fuelEighths != null && current.fuelEighths != null
      ? baseline.fuelEighths - current.fuelEighths
      : null;
  const evDropPct =
    baseline?.energy === 'EV' && current.energy === 'EV' && baseline.batteryPct != null && current.batteryPct != null
      ? baseline.batteryPct - current.batteryPct
      : null;

  return {
    newMarks: { minor, major }, preExisting, resolved, carriedOver,
    kmDriven, odometerWentBackwards, fuelShortfallEighths, evDropPct,
  };
}

/**
 * Map a battery % to the printed EV_LEVELS scale ('<40%', '>50%', '>60%', '>70%', '>80%').
 * The paper scale has a gap between 40 and 50. Gap values go to the NEAREST
 * boundary (40 or 50), ties (exactly 45) to the LOWER bucket: 40-45 -> '<40%',
 * 46-50 -> '>50%'. NaN and negatives give the lowest bucket; >100 clamps to the top. Upper buckets are inclusive at their lower edge (60 -> '>60%').
 */
export function evBucketFor(pct: number): string {
  if (!Number.isFinite(pct)) return Number.isNaN(pct) || pct < 0 ? EV_LEVELS[0] : EV_LEVELS[4];
  if (pct >= 80) return EV_LEVELS[4];
  if (pct >= 70) return EV_LEVELS[3];
  if (pct >= 60) return EV_LEVELS[2];
  if (pct > 45) return EV_LEVELS[1];
  return EV_LEVELS[0];
}

export function fuelLabelFor(eighths: number): string {
  const i = Number.isNaN(eighths) ? 0 : Math.min(8, Math.max(0, Math.round(eighths)));
  return FUEL_LEVELS[i];
}
