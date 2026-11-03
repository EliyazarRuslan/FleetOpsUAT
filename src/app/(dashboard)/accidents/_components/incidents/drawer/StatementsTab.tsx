'use client';

import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { incidentApi, statementEditorHref } from '../../../_lib/incidentApi';
import StatementCard from './StatementCard';
import type { IncidentTabProps } from './tabTypes';
import { useTabWrite } from './useTabWrite';

/** Statements tab: every SAS statement on the case, in the order the server sends them. */
export default function StatementsTab({ detail, caseId, canDo, refresh }: IncidentTabProps) {
  const router = useRouter();
  const write = useTabWrite(refresh);
  const canCreate = canDo('report-create');

  const startNew = async () => {
    let reportId: string | null = null;
    const ok = await write.run('new', async () => { reportId = (await incidentApi.startStatement(caseId)).id; });
    if (ok && reportId) router.push(statementEditorHref(caseId, reportId));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="section-title">Statements</h3>
        {canCreate && <Button variant="primary" size="sm" loading={write.busy === 'new'} onClick={startNew}>New statement</Button>}
      </div>
      {write.error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      {detail.statements.length === 0 ? (
        <EmptyState compact title="No statements yet" description={canCreate ? 'Start one here, or the driver can fill it in on mobile.' : 'The driver can fill one in on mobile.'} />
      ) : (
        detail.statements.map((statement) => (
          <StatementCard key={statement.id} caseId={caseId} statement={statement} canDo={canDo} refresh={refresh} />
        ))
      )}
    </div>
  );
}
