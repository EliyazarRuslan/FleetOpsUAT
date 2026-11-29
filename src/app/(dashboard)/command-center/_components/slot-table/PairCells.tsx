'use client';

import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { normalizeWorkshopScopes } from '../../_lib/workshopScopes';


/** One line per workshop/scope pair; each line truncates with a tooltip. */
function PairLines({ lines, cap = 'max-w-[14rem]' }: { lines: string[]; cap?: string }) {
  return (
    <div className="space-y-0.5">
      {lines.map((text, i) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
        <div key={i} className={`${cap} truncate leading-tight`} title={text || undefined}>
          {text || '—'}
        </div>
      ))}
    </div>
  );
}

/** Narrower below xl so the essential slot table fits its card at a 1024px viewport. */
const SCOPE_CAP = 'max-w-[9rem] xl:max-w-[14rem]';

/** Job Scope — one line per pair, same sequence as the Workshop column. */
export function ScopeCell({ job }: { job: DetailingJob }) {
  const pairs = normalizeWorkshopScopes(job.workshopScopes);
  if (pairs.length === 0) return <PairLines lines={[s(job.jobScope)]} cap={SCOPE_CAP} />;
  return <PairLines lines={pairs.map((p) => p.scope)} cap={SCOPE_CAP} />;
}

export function WorkshopCell({ job }: { job: DetailingJob }) {
  const pairs = normalizeWorkshopScopes(job.workshopScopes);
  if (pairs.length === 0) return <PairLines lines={[s(job.sendToWorkshop)]} />;
  return <PairLines lines={pairs.map((p) => p.workshop)} />;
}

/** No CCR/SRT on a pair yet — a warning word rather than a dash, so it reads as work to do. */
const NOT_ASSIGNED = <span className="cc-missing whitespace-nowrap">Not assigned</span>;

function CcrLine({ ccr, completed }: { ccr: string; completed?: boolean }) {
  if (!ccr) return <div className="leading-tight">{NOT_ASSIGNED}</div>;
  const state = completed ? 'Completed by the assigned CCR' : `Assigned to ${ccr} — in progress`;
  return (
    <div className="flex max-w-[12rem] items-center gap-1.5 leading-tight" title={state}>
      {/* Dispatch state dot: pulsing gold = in progress; green = visit done. */}
      <span
        className={`size-1.5 shrink-0 rounded-full ${completed ? 'bg-[var(--color-success)]' : 'animate-pulse bg-[var(--color-primary)]'}`}
        role="img"
        aria-label={state}
      />
      <span className="truncate text-neutral-700">{ccr}</span>
    </div>
  );
}

/** CCR/SRT — line-aligned with the Workshop column, assigned pairs first. */
export function CcrCell({ job }: { job: DetailingJob }) {
  const pairs = normalizeWorkshopScopes(job.workshopScopes);
  if (pairs.length === 0) return NOT_ASSIGNED;
  return (
    <div className="space-y-0.5">
      {pairs.map((p, i) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
        <CcrLine key={i} ccr={p.ccr?.trim() ?? ''} completed={p.completed} />
      ))}
    </div>
  );
}
