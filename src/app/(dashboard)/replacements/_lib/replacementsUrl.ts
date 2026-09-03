/** Build the combined page URL so tab switches and the universal search share one address. */
export function buildReplacementsUrl(args: { tab: string; q: string; assign?: string | null }): string {
  const params = new URLSearchParams();
  if (args.tab !== 'pool') params.set('tab', args.tab);
  const q = args.q.trim();
  if (q) params.set('q', q);
  if (args.assign) params.set('assign', args.assign);
  const query = params.toString();
  return query ? `/replacements?${query}` : '/replacements';
}
