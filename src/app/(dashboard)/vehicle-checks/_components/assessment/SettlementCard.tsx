import { fmtSgDateTime } from '@/lib/sgTime';
import type { AssessmentView } from '../../_lib/assessment/types';
import AssessmentPanel from './AssessmentPanel';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 text-sm">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-charcoal">{children}</dd>
    </div>
  );
}

/** Signed by / sent to / charge / outcome — shown once the settlement is signed. */
export default function SettlementCard({ view }: { view: AssessmentView }) {
  if (!view.signedAt && !view.sentAt) return null;
  return (
    <AssessmentPanel title="Settlement">
      <dl className="flex flex-col gap-2">
        {view.signedAt && <Row label="Signed">{view.signedByName ?? 'CCE'} · {fmtSgDateTime(view.signedAt)}</Row>}
        {view.sentAt && <Row label="Sent">{view.sentTo.join(', ')} · {fmtSgDateTime(view.sentAt)}</Row>}
        {view.charge && <Row label="Customer charge">{view.charge.ref} · {view.charge.status.toLowerCase()}</Row>}
        {view.outcomeNote && <Row label="Outcome note">{view.outcomeNote}</Row>}
      </dl>
    </AssessmentPanel>
  );
}
