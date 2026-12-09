import { matchesRateLogSearch, rateLogSearchTokens } from '@/lib/limousineRateLog';

export const RATE_LOG_SUGGESTIONS_MAX = 10;

/** Logged item paths to suggest under the search box: from 2 typed characters,
 *  matching every word, never the exact text already typed. */
export function rateLogSuggestions(items: readonly string[], query: string, max = RATE_LOG_SUGGESTIONS_MAX): string[] {
  const typed = query.trim();
  if (typed.length < 2) return [];
  const tokens = rateLogSearchTokens(query);
  return items.filter((p) => matchesRateLogSearch(p, tokens) && p.toLowerCase() !== typed.toLowerCase()).slice(0, max);
}

/** "12+ changes matching “x”, newest first." */
export function rateLogCountText(count: number, more: boolean, q: string): string {
  return `${count}${more ? '+' : ''} change${count === 1 ? '' : 's'}${q ? ` matching “${q}”` : ''}, newest first.`;
}

/** The empty-result message: filtered or not. */
export function rateLogEmptyText(filtered: boolean): { title: string; description: string } {
  return filtered
    ? { title: 'No changes match', description: 'Try fewer words, or another Rates filter.' }
    : { title: 'No rate changes logged yet', description: 'Changes saved in General Rates or Subcon Rates will appear here.' };
}
