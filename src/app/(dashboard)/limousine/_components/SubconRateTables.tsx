'use client';

import { CHAUFFEUR_RATE_FIELDS, type ChauffeurRateKey, type ChauffeurRates, type MalaysiaRates } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS, MALAYSIA_DESTINATION_LABEL, type MalaysiaDestination } from '@/lib/limousineTrip';
import { SUBCON_RATE_FIELDS, type SubconRateFieldKey, type SubconRateValues } from '@/lib/limousineSubconRates';
import { cellText } from '../_lib/rateCells';
import {
  malaysiaHoursText, malaysiaHoursValid, SUBCON_MONEY as MONEY, subconRowOf, type SubconPeriod,
} from '../_lib/subconSheet';
import { RATE_TD, RATE_TH, RateInput } from './RateInput';

const SECTION_HEADING = 'pb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink';

/** Vehicle Type × Subcon rate columns for one period. */
export function SubconVehicleTable({ rates, models, period, periodLabel, editing, onCell }: {
  rates: SubconRateValues;
  models: string[];
  period: SubconPeriod;
  periodLabel: string;
  editing: boolean;
  onCell: (model: string, key: SubconRateFieldKey, value: string) => void;
}) {
  return (
    <section aria-labelledby={`lj-subcon-${period}-heading`}>
      <h3 id={`lj-subcon-${period}-heading`} className={SECTION_HEADING}>{periodLabel}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[64rem] border-collapse text-sm">
          <thead>
            <tr className="bg-[var(--color-cream)]">
              <th scope="col" className={`${RATE_TH} text-left`}>Vehicle Type</th>
              {SUBCON_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={`${RATE_TH} text-center`}>{f.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {models.map((model) => {
              const values = subconRowOf(rates, period, model);
              return (
                <tr key={model} className="bg-surface-raised">
                  <th scope="row" className={`${RATE_TD} px-3 text-left font-semibold text-ink`}>{model}</th>
                  {SUBCON_RATE_FIELDS.map((f) => (
                    <td key={f.key} className={`${RATE_TD} text-center`}>
                      {editing
                        ? <RateInput id={`lj-subcon-${period}-${model}-${f.key}`} label={`${periodLabel} ${model} — ${f.label}`} field={f} value={values[f.key]} onChange={(v) => onCell(model, f.key, v)} />
                        : <span className={values[f.key] ? 'font-medium text-ink' : 'text-neutral-400'}>{cellText(f, values[f.key])}</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type MalaysiaChange = (destination: MalaysiaDestination, field: 'minHours' | 'rate', value: string) => void;

function SubconMalaysiaRow({ destination, cell, period, periodLabel, editing, onChange }: {
  destination: MalaysiaDestination;
  cell: MalaysiaRates[MalaysiaDestination];
  period: SubconPeriod;
  periodLabel: string;
  editing: boolean;
  onChange: MalaysiaChange;
}) {
  const label = MALAYSIA_DESTINATION_LABEL[destination];
  const hoursOk = malaysiaHoursValid(cell.minHours);
  return (
    <tr className="bg-surface-raised">
      <th scope="row" className={`${RATE_TD} px-3 text-left font-semibold text-ink`}>{label}</th>
      <td className={`${RATE_TD} text-center`}>
        {editing ? (
          <div className="flex items-center justify-center gap-1">
            <label htmlFor={`lj-subcon-${period}-${destination}-hours`} className="sr-only">{`${periodLabel} ${label} minimum booking hours`}</label>
            <input id={`lj-subcon-${period}-${destination}-hours`} inputMode="decimal" autoComplete="off" placeholder="—" value={cell.minHours} aria-invalid={!hoursOk}
              onChange={(e) => onChange(destination, 'minHours', e.target.value.replace(/[^\d.]/g, ''))}
              className={`dashboard-control h-8 w-16 rounded-md border bg-surface-raised px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${hoursOk ? 'border-[var(--color-control-border)]' : 'border-[var(--color-danger)]'}`} />
            <span className="text-xs text-neutral-500" aria-hidden="true">hrs</span>
          </div>
        ) : <span className={cell.minHours ? 'font-medium text-ink' : 'text-neutral-400'}>{malaysiaHoursText(cell.minHours)}</span>}
      </td>
      <td className={`${RATE_TD} text-center`}>
        {editing
          ? <RateInput id={`lj-subcon-${period}-${destination}-rate`} label={`${periodLabel} ${label} rate per hour`} field={MONEY} value={cell.rate} onChange={(v) => onChange(destination, 'rate', v)} />
          : <span className={cell.rate ? 'font-medium text-ink' : 'text-neutral-400'}>{cellText(MONEY, cell.rate)}</span>}
      </td>
    </tr>
  );
}

/** Malaysia Disposal for one period: minimum booking and rate per destination. */
export function SubconMalaysiaTable({ malaysia, period, periodLabel, editing, onChange }: {
  malaysia: MalaysiaRates;
  period: SubconPeriod;
  periodLabel: string;
  editing: boolean;
  onChange: MalaysiaChange;
}) {
  return (
    <section aria-labelledby={`lj-subcon-${period}-malaysia-heading`}>
      <h3 id={`lj-subcon-${period}-malaysia-heading`} className={SECTION_HEADING}>Malaysia Disposal — {periodLabel}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <thead>
            <tr className="bg-[var(--color-cream)]">
              <th scope="col" className={`${RATE_TH} text-left`}>Destination</th>
              <th scope="col" className={`${RATE_TH} text-center`}>Minimum booking (hours)</th>
              <th scope="col" className={`${RATE_TH} text-center`}>Rate / hour</th>
            </tr>
          </thead>
          <tbody>
            {MALAYSIA_DESTINATIONS.map((destination) => (
              <SubconMalaysiaRow key={destination} destination={destination} cell={malaysia[destination]} period={period} periodLabel={periodLabel} editing={editing} onChange={onChange} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const chauffeurText = (v: string) => (v ? `${cellText(MONEY, v)} / hour` : cellText(MONEY, ''));

/** Chauffeur Hourly Rates (the same for both periods). */
export function SubconChauffeurTable({ chauffeur, editing, onChange }: {
  chauffeur: ChauffeurRates;
  editing: boolean;
  onChange: (key: ChauffeurRateKey, value: string) => void;
}) {
  return (
    <section aria-labelledby="lj-subcon-chauffeur-heading">
      <h3 id="lj-subcon-chauffeur-heading" className={SECTION_HEADING}>Chauffeur Hourly Rates</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <thead>
            <tr className="bg-[var(--color-cream)]">
              {CHAUFFEUR_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={`${RATE_TH} text-center`}>{f.label}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="bg-surface-raised">
              {CHAUFFEUR_RATE_FIELDS.map((f) => (
                <td key={f.key} className={`${RATE_TD} text-center`}>
                  {editing
                    ? <RateInput id={`lj-subcon-chauffeur-${f.key}`} label={`Chauffeur ${f.label} (S$ per hour)`} field={MONEY} value={chauffeur[f.key]} onChange={(v) => onChange(f.key, v)} />
                    : <span className={chauffeur[f.key] ? 'font-medium text-ink' : 'text-neutral-400'}>{chauffeurText(chauffeur[f.key])}</span>}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
