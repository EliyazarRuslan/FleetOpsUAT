'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useRef, useState } from 'react';
import { toast } from '@/components/ui/Toast';
import { CONTROL_CLS } from '@/components/ui/form/controlStyles';
import { agreementStatusLabel } from '@/lib/agreementStatus';
import { isOpenStatus } from '@/lib/managementDashboard/identity';
import type { DetailingJob } from '../../_lib/types';
import { useAgreementRefresh } from '../../_lib/useAgreementRefresh';
import AgreementStatus from './AgreementStatus';

interface Props {
  job: DetailingJob;
  editable: boolean;
  handleSave: (id: string, key: string, value: string) => void;
}
type Feedback = { text: string; suggestion?: string };
type Check = ReturnType<typeof useAgreementRefresh>;
const button = 'interactive touch-hit rounded-md px-2 py-1 text-xs font-semibold text-neutral-600';
const unavailable = 'Could not reach Maximo just now. Try again in a moment.';

async function checkMessage(job: DetailingJob, check: Check): Promise<Feedback> {
  const data = await check();
  const match = data?.maximo;
  if (!data || !match || match.kind === 'unavailable') return { text: unavailable };
  if (match.kind === 'skipped') return { text: 'Checked a moment ago. Nothing new.' };
  if (match.kind === 'none') return { text: `No agreement in Maximo for ${job.vehicleNumber}.` };
  const no = match.agreementNo;
  if (!match.status) return { text: `Maximo has ${no}. Status unknown.` };
  if (!match.live) return { text: `${no} has ended in Maximo (${agreementStatusLabel(match.status)}).` };
  if (!job.agreementNo && data.agreementNo === no) toast(`Agreement ${no} added from Maximo.`, 'success');
  if (data.agreementNo === no) return { text: 'Matches Maximo.' };
  return { text: `Maximo now has ${no}.`, suggestion: no };
}

function CopyNumber({ no }: { no: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(no);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { toast('Could not copy agreement.'); }
  }
  return <button type="button" className={button} onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy'}</button>;
}

function EditNumber({ job, handleSave, close, children, feedback }: Pick<Props, 'job' | 'handleSave'> & {
  close: () => void; children: React.ReactNode; feedback?: Feedback;
}) {
  const [draft, setDraft] = useState<string>();
  const value = draft ?? job.agreementNo ?? '';
  function save() {
    if (value.trim() !== (job.agreementNo ?? '')) handleSave(job.id, 'agreementNo', value.trim());
    close();
  }
  return (
    <div className="min-w-0 text-xs text-neutral-600">
      <div className="flex flex-wrap items-center gap-1">
        <input aria-label="Agreement" maxLength={50} className={`${CONTROL_CLS} max-w-48 tabular-nums`}
          value={value} onChange={e => setDraft(e.target.value.replace(/\s/g, '').toUpperCase())}
          onKeyDown={e => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Enter') save();
            else close();
          }} />
        <button type="button" className={button} onClick={save}>Save</button>
        <button type="button" className={button} onClick={close}>Cancel</button>
        {children}
      </div>
      <p aria-live="polite">{feedback?.text}{feedback?.suggestion &&
        <button type="button" className={button} onClick={() => setDraft(feedback.suggestion)}>Use {feedback.suggestion}</button>}
      </p>
    </div>
  );
}

export default function AgreementEditor({ job, editable, handleSave }: Props) {
  const check = useAgreementRefresh(job);
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const request = useRef(0);
  const no = job.agreementNo;
  const title = job.agreementSource !== 'MAXIMO' ? 'Typed in FleetOps'
    : job.agreementCheckedAt ? `From Maximo · checked ${fmtDateTime(job.agreementCheckedAt)}` : 'From Maximo';
  const chip = 'cc-pill tabular-nums';
  async function verify() {
    setEditing(true);
    setFeedback({ text: 'Checking Maximo…' });
    const token = ++request.current;
    const message = await checkMessage(job, check);
    if (request.current === token) setFeedback(message);
  }
  const checkButton = job.agreementLookupConfigured !== false && isOpenStatus(job.status) &&
    <button type="button" className={button} onClick={verify}>Check Maximo</button>;
  if (!editable && !no) return null;
  if (editing && editable) return (
    <EditNumber job={job} handleSave={handleSave} close={() => { request.current++; setEditing(false); }} feedback={feedback}>
      {checkButton}
    </EditNumber>
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={no ? title : undefined}>
      {editable ? (
        <button type="button" className={`interactive touch-hit ${chip}`} data-tone="outline"
          onClick={() => { setFeedback(undefined); setEditing(true); }}>
          {no ? `Agreement ${no}` : '+ Add agreement'}
        </button>
      ) : <span className={chip} data-tone="outline">Agreement {no}</span>}
      {no && <AgreementStatus status={job.agreementStatus} />}
      {no ? <CopyNumber no={no} /> : checkButton}
    </span>
  );
}
