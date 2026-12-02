// A job's Back-To-Back links for the server sign check (jobMarking/
// signatureCheck): the B job it created and/or the parent job it is the B job
// of. Read pool; none until fc_back_to_back exists.
import { getReadPool } from '@/lib/db';
import { NO_BACK_TO_BACK_LINKS, type BackToBackLinks } from '@/lib/backToBack/signRules';
import { backToBackFactsFor, loadBackToBackLinkRows } from './cardLinks';
import { hasBackToBackTable } from './schema';

export async function loadBackToBackLinks(jobId: string): Promise<BackToBackLinks> {
  const pool = await getReadPool();
  if (!(await hasBackToBackTable(pool))) return NO_BACK_TO_BACK_LINKS;
  const facts = backToBackFactsFor(jobId, await loadBackToBackLinkRows(pool, [jobId]));
  return { parentJobId: facts.backToBackParentJobId, bJobId: facts.backToBackBJobId };
}
