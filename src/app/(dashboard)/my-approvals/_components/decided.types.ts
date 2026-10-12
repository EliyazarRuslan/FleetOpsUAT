/** One past decision. Mirrors DecidedItem in src/server/workflow/decidedQueries.ts plus the object label. */
export interface DecidedItem {
  actionId: number;
  instanceId: number;
  objectType: string;
  objectId: string;
  status: string;
  initiatorName: string | null;
  decision: 'APPROVE' | 'REJECT';
  comment: string | null;
  decidedAt: string | null;
  title?: string;
  subtitle?: string;
  requestedBy?: string;
}
