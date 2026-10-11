'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import type { ChainSummary } from '@/lib/replacementChain';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { needsYouClass, taskRowClass } from '../../_lib/slotRow';
import MobileJobFields from './MobileJobFields';

interface SlotMobileListProps {
  slotKey: string;
  rows: DetailingJob[];
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  needsYouFilter: NeedsYouCategory | null;
  chains: Map<string, ChainSummary>;
  canEdit: (field: string) => boolean;
  onAddJob: () => void;
  onAssign: (job: DetailingJob) => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

function CardSummary({ job: j, expanded }: { job: DetailingJob; expanded: boolean }) {
  const task = s(j.taskStatus);
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="whitespace-nowrap text-sm font-medium tabular-nums text-charcoal">{s(j.vehicleNumber) || '—'}</p>
            {task && <StatusBadge tone={task === 'DONE' ? 'success' : 'warning'} size="sm">{task === 'DONE' ? 'Done' : 'To do'}</StatusBadge>}
          </div>
          <p className="mt-0.5 truncate text-xs text-neutral-500">
            {s(j.company) || '—'}
            {s(j.jobPic) && <span className="text-neutral-400"> · Job PIC {s(j.jobPic)}</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StatusBadge status={j.status} size="sm" />
          <svg className={`size-4 text-neutral-400 transition-transform ${expanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
        </div>
      </div>
      {(s(j.pickUpBy) || s(j.replacementVehicle)) && (
        <p className="mt-1.5 truncate text-xs text-neutral-500">
          {s(j.pickUpBy) && <>Pickup: {s(j.pickUpBy)}</>}
          {s(j.pickUpBy) && s(j.replacementVehicle) && ' · '}
          {s(j.replacementVehicle) && <>Repl: <span className="tabular-nums">{s(j.replacementVehicle)}</span></>}
        </p>
      )}
    </>
  );
}

/** <md: one card per job; tapping a card opens its editable field grid. */
export default function SlotMobileList(props: SlotMobileListProps) {
  const { slotKey, rows, expandedId, setExpandedId, needsYouFilter, chains, canEdit, onAddJob, onAssign, handleSave, setSendTarget } = props;
  const getFresh = useFreshRegistry();
  return (
    <div className="divide-y divide-neutral-100 md:hidden">
      <div className="flex justify-end px-4 py-2">
        <Button variant="command" size="sm" onClick={onAddJob}>Add job</Button>
      </div>
      {rows.map((j) => {
        const expanded = expandedId === j.id;
        return (
          <div key={j.id} className={glowClass(getFresh('detailing', j.id))}>
            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : j.id)}
              aria-expanded={expanded}
              className={`w-full px-4 py-3 text-left transition-colors ${needsYouClass(j, slotKey, needsYouFilter)} ${taskRowClass(j, false)}`}
            >
              <CardSummary job={j} expanded={expanded} />
            </button>
            {expanded && (
              <MobileJobFields
                job={j}
                slotKey={slotKey}
                chain={chains.get(s(j.vehicleNumber).toUpperCase())}
                canEdit={canEdit}
                handleSave={handleSave}
                setSendTarget={setSendTarget}
                onAssign={() => onAssign(j)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
