import FormField from '@/components/ui/form/FormField';
import Spinner from '@/components/ui/spinner';
import { agreementStatusLabel } from '@/lib/agreementStatus';
import type { useAgreementLookup } from '../../_lib/useAgreementLookup';
import AgreementStatus from '../job-detail/AgreementStatus';
import { INPUT_CLS } from './formStyles';

type Lookup = ReturnType<typeof useAgreementLookup>;
const action = 'interactive touch-hit font-semibold underline';

function Hint({ lookup }: { lookup: Lookup }) {
  const { plate, match, value, changedPlate } = lookup;
  if (!plate) return 'Fills in from Maximo when you pick a plate.';
  if (!match) return <><Spinner size="sm" /> Checking Maximo…</>;
  if (match.kind === 'none') return 'No agreement in Maximo for this vehicle. You can still add the job.';
  if (match.kind === 'unavailable') {
    if (match.reason === 'unconfigured') return 'Optional.';
    return <>Could not check Maximo just now. Type it or leave blank — it fills in on its own later.{' '}
      <button type="button" className={action} onClick={lookup.retry}>Try again</button></>;
  }
  const no = match.agreementNo;
  if (!match.status) return `Maximo has ${no} for ${plate}. Status unknown.`;
  if (!match.live) return `Last agreement ${no} has ended in Maximo (${agreementStatusLabel(match.status)}). Leave blank or type one.`;
  if (value === no) return 'From Maximo.';
  return <>
    {changedPlate || !value ? `Maximo has ${no} for ${plate}.` : `Typed by you. Maximo has ${no}.`}{' '}
    <button type="button" className={action} onClick={lookup.useMatch}>{changedPlate ? 'Replace' : "Use Maximo's"}</button>
  </>;
}

export default function AgreementField({ id, lookup, readOnly }: { id: string; lookup: Lookup; readOnly?: boolean }) {
  if (readOnly) return (
    <FormField label="Agreement" htmlFor={id} className="sm:col-start-2 sm:row-start-2">
      <output id={id} className="flex h-10 items-center gap-2 text-sm tabular-nums">
        <span>{lookup.value || '—'}</span>
        <AgreementStatus status={lookup.status} />
      </output>
    </FormField>
  );
  return (
    <FormField label="Agreement" htmlFor={id} className="sm:col-start-2 sm:row-start-2">
      <div className="flex items-center gap-2">
        <input id={id} value={lookup.value} maxLength={50} placeholder="e.g. CCVL2602079"
          className={`${INPUT_CLS} min-w-0 tabular-nums`} onChange={e => lookup.type(e.target.value)}
          aria-describedby={`${id}-hint`} />
        <AgreementStatus status={lookup.status} />
      </div>
      <p id={`${id}-hint`} aria-live="polite" className="mt-1 text-xs text-neutral-500"><Hint lookup={lookup} /></p>
    </FormField>
  );
}
