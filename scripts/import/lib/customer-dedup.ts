/**
 * Customer name deduplication utility for one-time migration scripts.
 *
 * Excel sources contain heavy drift in customer names — abbreviations vs full
 * legal names, leading/trailing whitespace, multi-line strings, mixed case, and
 * varying corporate suffixes. This module clusters similar names using
 * normalization + token-set ratio + union-find, then picks a canonical form
 * per cluster.
 *
 * Pure functions only — no DB access, no side effects except `writeDedupReport`.
 *
 * @example Basic dedup
 * ```ts
 * const names = [
 *   "AETOS",
 *   "AETOS SECURITY MANAGEMENT PTE. LTD.",
 *   "  aetos security management  ",
 * ];
 * const map = deduplicateCustomers(names);
 * // map.get("AETOS") === "AETOS SECURITY MANAGEMENT"
 * // map.get("AETOS SECURITY MANAGEMENT PTE. LTD.") === "AETOS SECURITY MANAGEMENT"
 * ```
 *
 * @example Similarity
 * ```ts
 * similarity("ACME CORP", "ACME CORPORATION"); // ~0.5 (token-set)
 * similarity("ACME CORP.", "ACME");             // 1.0 after suffix strip
 * similarity("FOO", "BAR");                     // 0.0
 * ```
 *
 * @example Suffix stripping
 * ```ts
 * stripSuffix("AETOS SECURITY PTE. LTD.");  // "AETOS SECURITY"
 * stripSuffix("Acme Inc.");                  // "ACME"
 * stripSuffix("  foo\n  bar  ");             // "FOO BAR"
 * ```
 */

import * as fs from "fs";
import * as path from "path";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CustomerMatch {
  /** Normalized canonical form for the cluster. */
  canonical: string;
  /** Original input (pre-normalization). */
  raw: string;
  /** Confidence score in [0, 1]; 1 = exact normalized match. */
  confidence: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Corporate legal suffixes to strip. Order matters — longer phrases first so
 * "PTE. LTD." is stripped before "LTD." Entries are matched case-insensitively
 * after uppercasing. Dots and surrounding whitespace are normalized out.
 */
const CORPORATE_SUFFIXES: readonly string[] = [
  "PRIVATE LIMITED",
  "PTE LTD",
  "PVT LTD",
  "SDN BHD",
  "CO LTD",
  "LIMITED",
  "INCORPORATED",
  "CORPORATION",
  "COMPANY",
  "HOLDINGS",
  "GROUP",
  "LLC",
  "LLP",
  "LTD",
  "INC",
  "CORP",
  "CO",
  "PTE",
  "PVT",
  "GMBH",
  "AG",
  "SA",
  "BV",
];

const DEFAULT_THRESHOLD = 0.85;

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

/**
 * Strip corporate suffixes and normalize: trim, collapse whitespace (including
 * newlines), uppercase. Suffixes are removed iteratively from the right edge
 * until no more match.
 *
 * @example
 * stripSuffix("AETOS SECURITY MANAGEMENT PTE. LTD.") === "AETOS SECURITY MANAGEMENT"
 * stripSuffix("Acme Corp., Inc.")                     === "ACME"
 */
export function stripSuffix(s: string): string {
  // Collapse whitespace (including \n, \r, \t), strip dots and commas used in
  // suffix punctuation, uppercase, trim.
  let normalized = s
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  // Remove trailing punctuation & commas repeatedly (e.g. "INC.," -> "INC")
  // while also handling suffix phrases that contain internal dots like "PTE. LTD.".
  // Strategy: strip all periods from the working copy for matching, but keep
  // the original for output if no suffix matches.
  let changed = true;
  while (changed) {
    changed = false;
    // Remove trailing punctuation / commas / whitespace.
    const trimmed = normalized.replace(/[\s.,;:]+$/g, "");
    if (trimmed !== normalized) {
      normalized = trimmed;
      changed = true;
    }

    for (const suffix of CORPORATE_SUFFIXES) {
      // Build a regex that matches the suffix at the end, allowing optional
      // periods between tokens and flexible whitespace. E.g. "PTE LTD" must
      // also match "PTE. LTD." and "PTE.LTD".
      const parts = suffix.split(" ");
      const pattern =
        "(?:^|[\\s,])" +
        parts.map((p) => escapeRegex(p) + "\\.?").join("\\s*") +
        "\\s*$";
      const re = new RegExp(pattern, "i");
      if (re.test(normalized)) {
        normalized = normalized.replace(re, "").trim();
        // Also drop any trailing punctuation left behind.
        normalized = normalized.replace(/[\s.,;:]+$/g, "");
        changed = true;
        break;
      }
    }
  }

  return normalized;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Fully normalize for comparison: whitespace collapse, uppercase, suffix strip. */
function normalize(s: string): string {
  return stripSuffix(s);
}

// ---------------------------------------------------------------------------
// Similarity metrics
// ---------------------------------------------------------------------------

/**
 * Levenshtein distance between two strings using the two-row dynamic
 * programming approach (O(min(m,n)) memory). Inline — no external dep.
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Ensure `a` is the shorter string for minimal memory usage.
  if (a.length > b.length) {
    const tmp = a;
    a = b;
    b = tmp;
  }

  const m = a.length;
  const n = b.length;
  let prev = new Array<number>(m + 1);
  let curr = new Array<number>(m + 1);

  for (let i = 0; i <= m; i++) prev[i] = i;

  for (let j = 1; j <= n; j++) {
    curr[0] = j;
    for (let i = 1; i <= m; i++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[i] = Math.min(
        curr[i - 1] + 1, // insertion
        prev[i] + 1, // deletion
        prev[i - 1] + cost, // substitution
      );
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[m];
}

/** Levenshtein-based ratio in [0, 1]; 1 = identical, 0 = fully different. */
function levenshteinRatio(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/** Token-set ratio: |A ∩ B| / |A ∪ B| over whitespace-split tokens. */
function tokenSetRatio(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter(Boolean));
  const setB = new Set(b.split(/\s+/).filter(Boolean));
  if (setA.size === 0 && setB.size === 0) return 1;

  let intersection = 0;
  for (const t of setA) if (setB.has(t)) intersection++;
  const union = setA.size + setB.size - intersection;
  if (union === 0) return 0;
  return intersection / union;
}

/**
 * Compute similarity between two customer names after normalization. Combines
 * token-set ratio (handles word ordering, missing tokens) with a
 * Levenshtein-based ratio (handles typos, minor spelling differences).
 *
 * The result is the max of the two signals, so either strong token overlap OR
 * strong character-level similarity produces a high score. Clamped to [0, 1].
 *
 * @example
 * similarity("AETOS", "AETOS SECURITY") > 0.4  // shared token
 * similarity("ACME", "AMCE") > 0.6             // 1-char transposition
 * similarity("FOO", "BAR") === 0
 */
export function similarity(a: string, b: string): number {
  const normA = normalize(a);
  const normB = normalize(b);
  if (normA === normB) return 1;
  if (normA.length === 0 || normB.length === 0) return 0;

  const tokenScore = tokenSetRatio(normA, normB);
  const levScore = levenshteinRatio(normA, normB);
  return Math.max(tokenScore, levScore);
}

// ---------------------------------------------------------------------------
// Union-Find (Disjoint Set Union)
// ---------------------------------------------------------------------------

class UnionFind {
  private parent: number[];
  private rank: number[];

  constructor(size: number) {
    this.parent = new Array(size);
    this.rank = new Array(size).fill(0);
    for (let i = 0; i < size; i++) this.parent[i] = i;
  }

  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root];
    // Path compression.
    while (this.parent[x] !== root) {
      const next = this.parent[x];
      this.parent[x] = root;
      x = next;
    }
    return root;
  }

  union(x: number, y: number): void {
    const rx = this.find(x);
    const ry = this.find(y);
    if (rx === ry) return;
    if (this.rank[rx] < this.rank[ry]) {
      this.parent[rx] = ry;
    } else if (this.rank[rx] > this.rank[ry]) {
      this.parent[ry] = rx;
    } else {
      this.parent[ry] = rx;
      this.rank[rx]++;
    }
  }
}

// ---------------------------------------------------------------------------
// Canonical picker
// ---------------------------------------------------------------------------

/**
 * Pick canonical form from a cluster. Strategy:
 *   1. Normalize every name (uppercase, strip suffix, collapse whitespace).
 *   2. Score each by token count (full legal names have more distinctive
 *      tokens than abbreviations).
 *   3. Break ties by raw character length so "AETOS SECURITY MANAGEMENT"
 *      wins over "AETOS".
 *   4. Return the normalized uppercase form.
 *
 * @example
 * pickCanonical(["AETOS", "AETOS SECURITY MANAGEMENT PTE. LTD."])
 *   === "AETOS SECURITY MANAGEMENT"
 */
export function pickCanonical(cluster: string[]): string {
  if (cluster.length === 0) return "";
  const normalized = cluster.map((s) => normalize(s));

  let bestIdx = 0;
  let bestTokenCount = -1;
  let bestLen = -1;

  for (let i = 0; i < normalized.length; i++) {
    const tokens = normalized[i].split(/\s+/).filter(Boolean).length;
    const len = normalized[i].length;
    if (
      tokens > bestTokenCount ||
      (tokens === bestTokenCount && len > bestLen)
    ) {
      bestTokenCount = tokens;
      bestLen = len;
      bestIdx = i;
    }
  }

  return normalized[bestIdx];
}

// ---------------------------------------------------------------------------
// Main dedup entrypoint
// ---------------------------------------------------------------------------

/**
 * Cluster similar customer names and return a map from raw input to canonical
 * form. Pure function — no I/O.
 *
 * Algorithm:
 *   1. Normalize each input (strip suffix, uppercase, collapse whitespace).
 *   2. Pairwise compare all normalized pairs with `similarity()`.
 *   3. For each pair with score ≥ threshold, union their clusters.
 *   4. For each cluster, pick the canonical via `pickCanonical()`.
 *
 * Complexity: O(n²) comparisons, each comparison is O(k²) for Levenshtein
 * where k is average string length. Acceptable for one-time migration
 * scripts where n is typically < 10,000.
 *
 * Duplicate raw inputs collapse to the same map key; the last occurrence
 * wins (though the canonical is stable across occurrences).
 *
 * @param rawNames Original customer name strings from Excel.
 * @param threshold Minimum similarity to merge (default 0.85).
 * @returns Map where key = original raw string, value = canonical form.
 *
 * @example
 * const map = deduplicateCustomers([
 *   "AETOS",
 *   "AETOS SECURITY MANAGEMENT PTE. LTD.",
 *   "Starhub Ltd",
 *   "StarHub",
 * ], 0.5);
 * // map.get("AETOS") === "AETOS SECURITY MANAGEMENT"
 * // map.get("Starhub Ltd") === "STARHUB"
 */
export function deduplicateCustomers(
  rawNames: string[],
  threshold: number = DEFAULT_THRESHOLD,
): Map<string, string> {
  const result = new Map<string, string>();
  if (rawNames.length === 0) return result;

  const normalized = rawNames.map((s) => normalize(s));
  const n = rawNames.length;
  const dsu = new UnionFind(n);

  // Pairwise compare. O(n²) — fine for migration batches.
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // Short-circuit: identical normalized forms always merge.
      if (normalized[i] === normalized[j]) {
        dsu.union(i, j);
        continue;
      }
      if (normalized[i].length === 0 || normalized[j].length === 0) continue;

      const score = similarity(rawNames[i], rawNames[j]);
      if (score >= threshold) dsu.union(i, j);
    }
  }

  // Gather clusters.
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = dsu.find(i);
    const list = clusters.get(root);
    if (list) list.push(i);
    else clusters.set(root, [i]);
  }

  // Compute canonical per cluster; build raw -> canonical map.
  for (const indices of clusters.values()) {
    const clusterNames = indices.map((idx) => rawNames[idx]);
    const canonical = pickCanonical(clusterNames);
    for (const idx of indices) {
      result.set(rawNames[idx], canonical);
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// CSV audit report
// ---------------------------------------------------------------------------

/** Escape a single CSV field per RFC 4180. */
function csvEscape(field: string): string {
  if (field.includes('"') || field.includes(",") || field.includes("\n") || field.includes("\r")) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

/**
 * Write a CSV audit report with columns: raw, canonical, confidence.
 * Creates the parent directory if missing. Overwrites existing file.
 *
 * @example
 * writeDedupReport(
 *   [{ raw: "AETOS", canonical: "AETOS SECURITY MANAGEMENT", confidence: 0.92 }],
 *   "./out/dedup-report.csv",
 * );
 */
export function writeDedupReport(
  matches: Array<CustomerMatch>,
  outputPath: string,
): void {
  const dir = path.dirname(outputPath);
  if (dir && dir !== "." && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const header = "raw,canonical,confidence\n";
  const body = matches
    .map((m) => {
      const conf = m.confidence.toFixed(4);
      return `${csvEscape(m.raw)},${csvEscape(m.canonical)},${conf}`;
    })
    .join("\n");

  fs.writeFileSync(outputPath, header + body + (matches.length > 0 ? "\n" : ""), "utf8");
}
