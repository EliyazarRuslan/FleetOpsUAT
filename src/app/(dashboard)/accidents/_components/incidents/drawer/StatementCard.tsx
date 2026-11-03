'use client';

import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge from '@/components/ui/StatusBadge';
import type { StaffStatementDto } from '@/lib/accidents/web/types';
import { fmtSgDateTime } from '@/lib/sgTime';
import { incidentApi } from '../../../_lib/incidentApi';
import EmailStatementDialog from './EmailStatementDialog';
import RevealNricDialog from './RevealNricDialog';
import StatementActionBar from './StatementActionBar';
import StatementFactsView from './StatementFactsView';
import StatementFiles from './StatementFiles';
import { signatureRole, STATEMENT_STATUS, statementActions, statementFacts, type StatementPerson } from './statementModel';
import { useTabWrite } from './useTabWrite';

interface StatementCardProps {
  caseId: string;
  statement: StaffStatementDto;
  canDo: (action: string) => boolean;
  refresh: () => Promise<void>;
}

type OpenDialog = { kind: 'email' } | { kind: 'void' } | { kind: 'reveal'; person: StatementPerson } | null;

function CardHeader({ statement }: { statement: StaffStatementDto }) {
  const status = STATEMENT_STATUS[statement.status];
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      <span className="text-sm text-neutral-600">Started {statement.startedBy === 'MOBILE' ? 'on mobile' : 'in the office'}</span>
      {statement.signedAt && <span className="text-sm tabular-nums text-neutral-600">Signed {fmtSgDateTime(statement.signedAt)}</span>}
      <span className="ml-auto text-xs tabular-nums text-neutral-500">Updated {fmtSgDateTime(statement.updatedAt)}</span>
    </header>
  );
}

function Signatures({ signatures }: { signatures: StaffStatementDto['signatures'] }) {
  if (signatures.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-sm" aria-label="Signatures">
      {signatures.map((s) => (
        <li key={`${s.role}-${s.signedAt}`} className="flex flex-wrap gap-x-2">
          <span className="text-neutral-500">{signatureRole(s.role)}</span>
          <span className="text-ink">{s.name ?? '—'}</span>
          <span className="tabular-nums text-neutral-500">{fmtSgDateTime(s.signedAt)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One statement: status, facts with masked NRICs, signatures, files and actions. */
export default function StatementCard({ caseId, statement, canDo, refresh }: StatementCardProps) {
  const write = useTabWrite(refresh);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const facts = statementFacts(statement.form);
  const actions = statementActions(statement, canDo);

  const open = (next: OpenDialog) => { write.clearError(); setNotice(null); setDialog(next); };
  const makePdf = () => { void write.run('pdf', () => incidentApi.makePdf(caseId, statement.id)); };
  const voidIt = async ({ reason }: { reason: string }) => {
    if (await write.run('void', () => incidentApi.voidStatement(caseId, statement.id, reason))) setDialog(null);
  };

  return (
    <article className="card space-y-4 p-4" aria-label={`Statement, ${STATEMENT_STATUS[statement.status].label.toLowerCase()}`}>
      <CardHeader statement={statement} />
      {statement.status === 'VOID' && statement.voidReason && <p className="text-sm text-neutral-600">Void: {statement.voidReason}</p>}
      <StatementFactsView facts={facts} onReveal={actions.reveal ? (person) => open({ kind: 'reveal', person }) : undefined} />
      <Signatures signatures={statement.signatures} />
      <StatementFiles caseId={caseId} statement={statement} canReveal={actions.reveal} />
      <StatementActionBar caseId={caseId} reportId={statement.id} actions={actions} makingPdf={write.busy === 'pdf'} onMakePdf={makePdf} onEmail={() => open({ kind: 'email' })} onVoid={() => open({ kind: 'void' })} />
      {notice && <p role="status" className="text-sm text-[var(--status-success-fg)]">{notice}</p>}
      {write.error && dialog?.kind !== 'void' && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      {dialog?.kind === 'reveal' && <RevealNricDialog caseId={caseId} reportId={statement.id} person={dialog.person} onClose={() => setDialog(null)} refresh={refresh} />}
      {dialog?.kind === 'email' && (
        <EmailStatementDialog caseId={caseId} reportId={statement.id} driverEmail={facts.driverEmail} canSendFull={actions.emailFull} refresh={refresh} onClose={() => setDialog(null)} onSent={(to) => { setDialog(null); setNotice(`PDF sent to ${to.join(', ')}.`); }} />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'void'}
        onClose={() => setDialog(null)}
        onConfirm={voidIt}
        title="Void this statement?"
        description="A void statement stays on the case for the record but can no longer be signed, emailed or edited."
        confirmLabel="Void statement"
        variant="danger"
        loading={write.busy === 'void'}
        reason={{ label: 'Reason', required: true, placeholder: 'e.g. Duplicate of the statement signed on mobile' }}
      >
        {write.error && dialog?.kind === 'void' && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      </ConfirmDialog>
    </article>
  );
}
