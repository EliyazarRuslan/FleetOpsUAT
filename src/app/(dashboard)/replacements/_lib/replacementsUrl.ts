/** Build the combined page URL so tab switches and the universal search share one address. */
import { POOL_STATUS_OPTIONS } from '@/components/vehicle-availability/statusVocabulary';

export function resolvePoolStatus(raw: string | null): string {
  return POOL_STATUS_OPTIONS.find(option => option === raw) ?? '';
}

export interface ReplacementUrlState { tab: string; q: string; assign?: string | null; status?: string; ready?: boolean }
export function buildReplacementsUrl(args: ReplacementUrlState): string {
  const params = new URLSearchParams();
  if (args.tab !== 'pool') params.set('tab', args.tab);
  const q = args.q.trim();
  if (q) params.set('q', q);
  if (args.assign) params.set('assign', args.assign);
  if (args.status) params.set('status', args.status);
  if (args.ready) params.set('ready', '1');
  const query = params.toString();
  return query ? `/replacements?${query}` : '/replacements';
}
