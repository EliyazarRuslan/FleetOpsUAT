'use client';

import { ENDING_CONTRACTS_QUERY_KEY } from './ContractEndingNotice';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import EmptyState from '@/components/ui/EmptyState';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import CustomerAccountField, { type CustomerAccount } from './CustomerAccountField';
import { ADDITIONAL_CHARGES_QUERY_KEY } from './AdditionalChargesTable';
import MasterRateDocuments, { masterRateDocumentError, uploadMasterRateDocument } from './MasterRateDocuments';
import { CHAUFFEUR_RATE_FIELDS, cleanRateFieldInput, RATE_FIELDS, type AdditionalCharge, type RateSet } from '@/lib/limousineRates';
import { formatJobDate, formatJobDateOfInstant, MALAYSIA_DESTINATIONS, MALAYSIA_DESTINATION_LABEL } from '@/lib/limousineTrip';
import { creditsRemaining, emptyAccountMasterRateValues, MASTER_CREDITS_MAX, MASTER_RATE_DOCUMENT_ACCEPT, type AccountMasterRatePeriod, type AccountMasterRateRow, type AccountMasterRateValues } from '@/lib/limousineAccountRates';

interface AccountListResponse { success: boolean; data: CustomerAccount[] }
type AccountMasterRateSummary = Pick<AccountMasterRatePeriod, 'id' | 'effectiveFrom' | 'effectiveTo' | 'updatedAt'>;
interface PeriodListResponse { success: boolean; data: AccountMasterRateSummary[] }
interface PeriodResponse { success: boolean; data: AccountMasterRateSummary }
interface PeriodDetailsResponse { success: boolean; data: AccountMasterRatePeriod }
interface VehicleTypeResponse { success: boolean; data: { id: string; name: string }[] }
interface AdditionalChargeResponse { success: boolean; data: AdditionalCharge[] }

function singaporeDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

/** Limousine Credits as typed → whole number, '' → null (none). */
export function parseCreditsInput(value: string): number | null {
  const digits = value.replace(/\D/g, '').slice(0, String(MASTER_CREDITS_MAX).length);
  return digits ? Math.min(Number(digits), MASTER_CREDITS_MAX) : null;
}

/** The Transfer jobs that claimed this contract's Limousine Credits. */
export function MasterCreditClaims({ period }: { period: AccountMasterRatePeriod }) {
  const claims = period.creditClaims ?? [];
  const used = period.creditsUsed ?? 0;
  const held = period.creditsReserved ?? 0;
  return (
    <section aria-labelledby={`lj-credit-claims-${period.id}`} className="rounded-lg border border-[var(--color-warm-border)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={`lj-credit-claims-${period.id}`} className="text-sm font-semibold text-charcoal">Limousine Credits claimed</h4>
        <p className="text-xs text-neutral-500 tabular-nums">
          {period.credits == null ? `${used} used · ${held} held · no credits set` : `${used} of ${period.credits} used · ${held} held · ${creditsRemaining(period)} left`}
        </p>
      </div>
      {claims.length ? (
        <table className="mt-2 w-full border-collapse text-sm">
          <thead><tr className="text-left">
            <th scope="col" className="label-th border-b border-[var(--color-warm-border)] py-1.5 pr-3">Job</th>
            <th scope="col" className="label-th border-b border-[var(--color-warm-border)] py-1.5 pr-3">Pickup date</th>
            <th scope="col" className="label-th border-b border-[var(--color-warm-border)] py-1.5 pr-3">Claimed</th>
            <th scope="col" className="label-th border-b border-[var(--color-warm-border)] py-1.5">Credit</th>
          </tr></thead>
          <tbody>{claims.map((claim) => (
            <tr key={claim.bookingId}>
              <td className="border-b border-[var(--color-warm-border)] py-1.5 pr-3 font-semibold text-charcoal">{claim.jobCode ? `#${claim.jobCode}` : 'Job deleted'}</td>
              <td className="border-b border-[var(--color-warm-border)] py-1.5 pr-3 tabular-nums">{claim.pickupDate ? formatJobDate(claim.pickupDate) : '—'}</td>
              <td className="border-b border-[var(--color-warm-border)] py-1.5 pr-3 tabular-nums">{formatJobDateOfInstant(claim.claimedAt)}</td>
              <td className="border-b border-[var(--color-warm-border)] py-1.5">
                {claim.state === 'USED'
                  ? <StatusBadge status={claim.cancelled ? 'Used — cancelled' : 'Used'} tone="success" size="sm" />
                  : claim.state === 'REFUNDED'
                    ? <StatusBadge status="Refunded — cancelled" tone="neutral" size="sm" />
                    : <StatusBadge status="Held until completed or outsourced" tone="warning" size="sm" />}
              </td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="mt-2 text-sm text-neutral-500">No jobs have claimed a credit yet.</p>}
    </section>
  );
}

export const TABLE_INPUT_CLASS = '[&_input]:!rounded-none [&_input]:!border-0 [&_input]:bg-black [&_input]:text-white [&_input]:placeholder:text-white/60';

function accountLabel(account: CustomerAccount) {
  return account.account_code || account.company_name || `${account.first_name} ${account.last_name}`.trim() || 'Unnamed account';
}

/** A dark rate table. With onFollowGeneral it collapses to "Following General
 *  rates"; without it (Subcon Rates) the table is always shown. */
export function FollowGeneralSection({
  title, followsGeneral = false, onFollowGeneral, children,
}: {
  title: string;
  followsGeneral?: boolean;
  onFollowGeneral?: () => void;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(!followsGeneral);
  if (!onFollowGeneral) {
    return (
      <section className="overflow-hidden rounded-lg border border-[var(--color-primary)] bg-[var(--color-charcoal)] text-white">
        <div className="border-b border-[var(--color-primary)] px-3 py-2"><h4 className="text-sm font-semibold text-white">{title}</h4></div>
        {children}
      </section>
    );
  }
  return (
    <section className="overflow-hidden rounded-lg border border-[var(--color-primary)] bg-[var(--color-charcoal)] text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-primary)] px-3 py-2">
        <h4 className="text-sm font-semibold text-white">{title}</h4>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={expanded}
          className="border-[var(--color-primary)] bg-[var(--color-charcoal)] text-white hover:bg-white/10 hover:text-white"
          onClick={() => {
            if (expanded) {
              onFollowGeneral();
              setExpanded(false);
            } else {
              setExpanded(true);
            }
          }}
        >{expanded ? 'Follow General rates' : 'Extend table'}</Button>
      </div>
      {expanded ? children : <p className="px-3 py-2 text-sm text-white">Following General rates</p>}
    </section>
  );
}

/** A Vehicle model × rate-column table. `fields` picks the columns: RATE_FIELDS
 *  for Master contracts, SUBCON_RATE_FIELDS for Subcon Rates. */
export function RateMatrix<K extends string>({
  title, rows, models, setRows, fields, vehicleLabel = 'Vehicle model', followGeneral = true, placeholder = 'General rates',
}: {
  title: string;
  rows: { vehicleType: string; values: Record<K, string> }[];
  models: string[];
  setRows: (rows: { vehicleType: string; values: Record<K, string> }[]) => void;
  fields: readonly { key: K; label: string; kind: 'money' | 'hours' }[];
  vehicleLabel?: string;
  /** false: no "Follow General rates" toggle — blank cells are simply blank. */
  followGeneral?: boolean;
  placeholder?: string;
}) {
  const emptyValues = () => Object.fromEntries(fields.map((field) => [field.key, ''])) as Record<K, string>;
  const matrix = models.map((name) => rows.find((row) => row.vehicleType.toLowerCase() === name.toLowerCase())
    ?? { vehicleType: name, values: emptyValues() });
  const followsGeneral = matrix.every((row) => fields.every((field) => !row.values[field.key]?.trim()));
  return (
    <FollowGeneralSection
      title={title}
      followsGeneral={followsGeneral}
      onFollowGeneral={followGeneral ? () => setRows(matrix.map((row) => ({ ...row, values: emptyValues() }))) : undefined}
    >
      <div className="overflow-x-auto">
        <table className={`w-full ${fields.length > 6 ? 'min-w-[64rem]' : 'min-w-[52rem]'} border-collapse text-sm text-white`}>
          <thead><tr className="bg-black">
            <th className="border border-[var(--color-primary)] px-2 py-2 text-left text-white">{vehicleLabel}</th>
            {fields.map((field) => <th key={field.key} className="border border-[var(--color-primary)] px-2 py-2 text-white">{field.label}</th>)}
          </tr></thead>
          <tbody>{matrix.map((row) => (
            <tr key={row.vehicleType} className="bg-[var(--color-charcoal)]">
              <th scope="row" className="border border-[var(--color-primary)] px-2 py-2 text-left font-semibold text-white">{row.vehicleType}</th>
              {fields.map((field) => (
                <td key={field.key} className="border border-[var(--color-primary)] p-1.5">
                  <Input
                    aria-label={`${title} ${row.vehicleType} ${field.label}`}
                    inputSize="sm"
                    inputMode={field.kind === 'hours' ? 'numeric' : 'decimal'}
                    placeholder={placeholder}
                    className={TABLE_INPUT_CLASS}
                    value={row.values[field.key]}
                    onChange={(event) => setRows(matrix.map((current) => current.vehicleType === row.vehicleType
                      ? { ...current, values: { ...current.values, [field.key]: cleanRateFieldInput(field, event.target.value) } }
                      : current))}
                  />
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </FollowGeneralSection>
  );
}

function MasterRateEditor({
  accountId, period, onChange,
}: {
  accountId: string;
  period: AccountMasterRatePeriod;
  onChange: (period: AccountMasterRatePeriod) => void;
}) {
  const queryClient = useQueryClient();
  const vehicles = useQuery<VehicleTypeResponse>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });
  const additional = useQuery<AdditionalChargeResponse>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/additional-charges')),
  });
  const models = Array.from(new Set([
    ...(vehicles.data?.data ?? []).map((vehicle) => vehicle.name),
    ...period.standard.map((row) => row.vehicleType),
    ...period.peak.map((row) => row.vehicleType),
  ])).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

  const save = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates/${encodeURIComponent(period.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        effectiveFrom: period.effectiveFrom,
        effectiveTo: period.effectiveTo,
        credits: period.credits ?? null,
        rates: {
          standard: period.standard,
          peak: period.peak,
          chauffeur: period.chauffeur,
          malaysia: period.malaysia,
          additionalCharges: period.additionalCharges,
        },
      }),
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates', accountId] });
      await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rate-period', accountId, period.id] });
      await queryClient.invalidateQueries({ queryKey: ENDING_CONTRACTS_QUERY_KEY });
    },
  });

  function setRateSet(set: RateSet, rows: AccountMasterRateRow[]) {
    onChange({ ...period, [set]: rows });
  }

  function setGeneralRate(key: string, value: string) {
    if (key in period.chauffeur) {
      onChange({ ...period, chauffeur: { ...period.chauffeur, [key]: value } });
      return;
    }
    for (const destination of MALAYSIA_DESTINATIONS) {
      if (key === `${destination}-rate`) {
        onChange({ ...period, malaysia: { ...period.malaysia, [destination]: { ...period.malaysia[destination], rate: value } } });
      } else if (key === `${destination}-hours`) {
        onChange({ ...period, malaysia: { ...period.malaysia, [destination]: { ...period.malaysia[destination], minHours: value } } });
      }
    }
  }

  const malaysiaFollowsGeneral = MALAYSIA_DESTINATIONS.every((destination) => (
    !period.malaysia[destination].minHours.trim() && !period.malaysia[destination].rate.trim()
  ));

  function followGeneralMalaysiaRates() {
    onChange({
      ...period,
      malaysia: Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => [destination, { minHours: '', rate: '' }])) as AccountMasterRatePeriod['malaysia'],
    });
  }

  const chauffeurFollowsGeneral = CHAUFFEUR_RATE_FIELDS.every((field) => !period.chauffeur[field.key].trim());

  function followGeneralChauffeurRates() {
    onChange({
      ...period,
      chauffeur: Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [field.key, ''])) as AccountMasterRatePeriod['chauffeur'],
    });
  }

  const additionalFollowsGeneral = period.additionalCharges.every((charge) => !charge.charge.trim());

  function followGeneralAdditionalCharges() {
    onChange({ ...period, additionalCharges: period.additionalCharges.map((charge) => ({ ...charge, charge: '' })) });
  }

  function setAdditional(code: string, field: 'charge' | 'description', value: string) {
    const current = period.additionalCharges.find((charge) => charge.code === code)
      ?? { code, charge: '', description: '' };
    const next = { ...current, [field]: value };
    onChange({
      ...period,
      additionalCharges: [...period.additionalCharges.filter((charge) => charge.code !== code), next],
    });
  }

  return (
    <div className="space-y-4 rounded-lg border border-[var(--color-warm-border)] p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Effective from" required type="date" value={period.effectiveFrom}
          onChange={(event) => onChange({ ...period, effectiveFrom: event.target.value })} />
        <Input label="Effective until" type="date" min={period.effectiveFrom} value={period.effectiveTo ?? ''}
          onChange={(event) => onChange({ ...period, effectiveTo: event.target.value || null })} />
      </div>
      {vehicles.isLoading || additional.isLoading ? <p className="text-sm text-neutral-500">Loading rate fields...</p>
        : vehicles.isError ? <p role="alert" className="text-sm text-[var(--color-danger)]">{vehicles.error.message}</p>
        : additional.isError ? <p role="alert" className="text-sm text-[var(--color-danger)]">{additional.error.message}</p>
        : <>
          <RateMatrix title="Normal Period" rows={period.standard} models={models} fields={RATE_FIELDS} setRows={(rows) => setRateSet('standard', rows)} />
          <RateMatrix title="Peak Period" rows={period.peak} models={models} fields={RATE_FIELDS} setRows={(rows) => setRateSet('peak', rows)} />
          <FollowGeneralSection title="Chauffeur rates" followsGeneral={chauffeurFollowsGeneral} onFollowGeneral={followGeneralChauffeurRates}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
                <thead><tr className="bg-black">
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-left text-white">Rate</th>
                  {CHAUFFEUR_RATE_FIELDS.map((field) => (
                    <th key={field.key} scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">{field.label}</th>
                  ))}
                </tr></thead>
                <tbody>
                  <tr className="bg-[var(--color-charcoal)]">
                    <th scope="row" className="border border-[var(--color-primary)] px-2 py-2 text-left font-semibold text-white">Rate / hour</th>
                    {CHAUFFEUR_RATE_FIELDS.map((field) => (
                      <td key={field.key} className="border border-[var(--color-primary)] p-1.5">
                        <Input aria-label={`Chauffeur ${field.label} rate per hour`} inputSize="sm" inputMode="decimal"
                          placeholder="General rates" className={TABLE_INPUT_CLASS}
                          value={period.chauffeur[field.key]}
                          onChange={(event) => setGeneralRate(field.key, event.target.value.replace(/[^\d.]/g, ''))} />
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </FollowGeneralSection>
          <FollowGeneralSection title="Malaysia Disposal" followsGeneral={malaysiaFollowsGeneral} onFollowGeneral={followGeneralMalaysiaRates}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
                <thead><tr className="bg-black">
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-left text-white">Destination</th>
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">Minimum booking (hours)</th>
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">Rate / hour</th>
                </tr></thead>
                <tbody>{MALAYSIA_DESTINATIONS.map((destination) => (
                  <tr key={destination} className="bg-[var(--color-charcoal)]">
                    <th scope="row" className="border border-[var(--color-primary)] px-2 py-2 text-left font-semibold text-white">{MALAYSIA_DESTINATION_LABEL[destination]}</th>
                    <td className="border border-[var(--color-primary)] p-1.5">
                      <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} minimum booking hours`} inputSize="sm" inputMode="decimal"
                        placeholder="General rates" className="[&_input]:!rounded-none [&_input]:!border-0 [&_input]:bg-black [&_input]:text-white [&_input]:placeholder:text-white/60"
                        value={period.malaysia[destination].minHours}
                        onChange={(event) => setGeneralRate(`${destination}-hours`, event.target.value.replace(/[^\d.]/g, ''))} />
                    </td>
                    <td className="border border-[var(--color-primary)] p-1.5">
                      <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} rate per hour`} inputSize="sm" inputMode="decimal"
                        placeholder="General rates" className="[&_input]:!rounded-none [&_input]:!border-0 [&_input]:bg-black [&_input]:text-white [&_input]:placeholder:text-white/60"
                        value={period.malaysia[destination].rate}
                        onChange={(event) => setGeneralRate(`${destination}-rate`, event.target.value.replace(/[^\d.]/g, ''))} />
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </FollowGeneralSection>
          <FollowGeneralSection title="Additional charges" followsGeneral={additionalFollowsGeneral} onFollowGeneral={followGeneralAdditionalCharges}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
                <thead><tr className="bg-black">
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-left text-white">Item</th>
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">General rate</th>
                  <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">Account rate</th>
                </tr></thead>
                <tbody>{additional.data?.data.filter((charge) => charge.code).map((charge) => {
                  const custom = period.additionalCharges.find((item) => item.code === charge.code);
                  return (
                    <tr key={charge.code} className="bg-[var(--color-charcoal)]">
                      <th scope="row" className="border border-[var(--color-primary)] px-2 py-2 text-left font-semibold text-white">{charge.item}</th>
                      <td className="border border-[var(--color-primary)] px-2 py-2 text-center tabular-nums text-white">S${charge.charge}</td>
                      <td className="border border-[var(--color-primary)] p-1.5">
                        <Input aria-label={`${charge.item} account rate`} inputSize="sm" inputMode="decimal"
                          placeholder="General rates" className={TABLE_INPUT_CLASS} value={custom?.charge ?? ''}
                          onChange={(event) => setAdditional(charge.code!, 'charge', event.target.value.replace(/[^\d.]/g, ''))} />
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </FollowGeneralSection>
        </>}
      <MasterCreditClaims period={period} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1"><MasterRateDocuments accountId={accountId} periodId={period.id} /></div>
        <div className="flex flex-col items-end gap-2">
          {(save.error || save.isSuccess) && <p role="status" className={`text-sm ${save.error ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}>{save.error?.message ?? 'Master contract saved.'}</p>}
          <HoldToConfirmButton variant="primary" onConfirm={() => save.mutate()} loading={save.isPending}
            label={save.isPending ? 'Saving...' : 'Hold to save Master contract - 3s'} progressClassName="bg-black/25" />
        </div>
      </div>
    </div>
  );
}

function MasterContractDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (account: CustomerAccount, periodId: string, uploadWarning: string | null) => void;
}) {
  const [selectedAccount, setSelectedAccount] = useState<CustomerAccount | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [accountText, setAccountText] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(singaporeDate);
  const [effectiveTo, setEffectiveTo] = useState('');
  const [credits, setCredits] = useState<number | null>(null);
  const [rates, setRates] = useState<AccountMasterRateValues>(emptyAccountMasterRateValues);
  const vehicles = useQuery<VehicleTypeResponse>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });
  const models = (vehicles.data?.data ?? []).map((vehicle) => vehicle.name);
  const create = useMutation({
    mutationFn: async () => {
      if (!selectedAccount) throw new Error('Select an account');
      const created = await readJson<PeriodResponse>(await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount.id)}/master-rates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ effectiveFrom, effectiveTo, rates, credits }),
      }));
      // The contract exists now — a failed attachment must not block or duplicate it,
      // so failures are reported for the user to retry from the editor.
      const failed: string[] = [];
      for (const file of files) {
        try {
          await uploadMasterRateDocument(selectedAccount.id, created.data.id, file);
        } catch (error) {
          console.error('[account master rates] contract document upload failed:', error);
          failed.push(file.name);
        }
      }
      return { periodId: created.data.id, failed };
    },
    onSuccess: ({ periodId, failed }) => {
      const warning = failed.length
        ? `Master contract created, but ${failed.join(', ')} could not be attached. Attach ${failed.length === 1 ? 'it' : 'them'} again under Contract documents.`
        : null;
      if (selectedAccount) onCreated(selectedAccount, periodId, warning);
      onClose();
    },
  });

  const fileErrors = files.map(masterRateDocumentError).filter(Boolean);

  function setRateSet(set: RateSet, rows: AccountMasterRateRow[]) {
    setRates((current) => ({ ...current, [set]: rows }));
  }

  function setMalaysia(destination: typeof MALAYSIA_DESTINATIONS[number], field: 'minHours' | 'rate', value: string) {
    setRates((current) => ({
      ...current,
      malaysia: {
        ...current.malaysia,
        [destination]: { ...current.malaysia[destination], [field]: value },
      },
    }));
  }

  const malaysiaFollowsGeneral = MALAYSIA_DESTINATIONS.every((destination) => (
    !rates.malaysia[destination].minHours.trim() && !rates.malaysia[destination].rate.trim()
  ));

  function followGeneralMalaysiaRates() {
    setRates((current) => ({
      ...current,
      malaysia: Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => [destination, { minHours: '', rate: '' }])) as AccountMasterRateValues['malaysia'],
    }));
  }

  const canCreate = Boolean(selectedAccount && effectiveFrom && effectiveTo && effectiveTo >= effectiveFrom)
    && fileErrors.length === 0 && !vehicles.isLoading && !vehicles.isError && !create.isPending;
  const handleClose = () => {
    if (!create.isPending) onClose();
  };

  return (
    <Dialog
      isOpen
      onClose={handleClose}
      size="full"
      className="!bg-black [&>div:first-child]:!border-[var(--color-primary)] [&>div:last-child]:!border-[var(--color-primary)] [&>div:last-child]:!bg-[var(--color-charcoal)]"
      ariaLabelledBy="lj-new-master-contract-heading"
      blockBackdropClose={create.isPending}
      header={<h2 id="lj-new-master-contract-heading" className="text-lg font-semibold text-white">Add Master contract</h2>}
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={create.isPending} onClick={handleClose}>Cancel</Button>
          <Button type="button" disabled={!canCreate} onClick={() => create.mutate()}>{create.isPending ? 'Saving...' : 'Create Master contract'}</Button>
        </div>
      )}
    >
      <div className="space-y-5 bg-black p-5 text-white [&_label.label-th]:!text-white [&_input]:border-[var(--color-primary)] [&_input]:bg-[var(--color-charcoal)] [&_input]:text-white [&_input]:placeholder:text-white/60">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <CustomerAccountField
              text={accountText}
              onTextChange={setAccountText}
              selected={selectedAccount}
              onSelect={setSelectedAccount}
              showSelectedAccountDetails={false}
            />
          </div>
          <Input label="Active from" required type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} />
          <Input label="Active until" required type="date" min={effectiveFrom} value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} />
          <Input label="Limousine Credits" inputMode="numeric" placeholder="0" value={credits === null ? '' : String(credits)}
            onChange={(event) => setCredits(parseCreditsInput(event.target.value))} />
          <div className="sm:col-span-2">
            <label htmlFor="lj-new-master-contract-files" className="label-th">Contract documents</label>
            <input id="lj-new-master-contract-files" type="file" multiple accept={MASTER_RATE_DOCUMENT_ACCEPT}
              className="mt-1 block w-full text-sm text-white file:mr-3 file:rounded-md file:border file:border-[var(--color-primary)] file:bg-[var(--color-charcoal)] file:px-3 file:py-1.5 file:text-sm file:text-white"
              onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
            <p className="mt-1 text-xs text-white/70">Optional. PDF, image, Word or Excel, up to 15MB each.</p>
            {fileErrors.length > 0 && <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{fileErrors.join(' ')}</p>}
          </div>
        </div>
        <p className="text-sm text-white">Blank cells follow General Rates.</p>
        {create.error && <p role="alert" className="text-sm text-[var(--color-danger)]">{create.error.message}</p>}
        {vehicles.isLoading ? <p className="text-sm text-neutral-500">Loading vehicle models...</p>
          : vehicles.isError ? <p role="alert" className="text-sm text-[var(--color-danger)]">{vehicles.error.message}</p>
          : <>
            <RateMatrix title="Normal Period" rows={rates.standard} models={models} fields={RATE_FIELDS} setRows={(rows) => setRateSet('standard', rows)} />
            <RateMatrix title="Peak Period" rows={rates.peak} models={models} fields={RATE_FIELDS} setRows={(rows) => setRateSet('peak', rows)} />
            <FollowGeneralSection title="Malaysia Disposal" followsGeneral={malaysiaFollowsGeneral} onFollowGeneral={followGeneralMalaysiaRates}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
                  <thead><tr className="bg-black">
                    <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-left text-white">Destination</th>
                    <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">Minimum booking (hours)</th>
                    <th scope="col" className="border border-[var(--color-primary)] px-2 py-2 text-white">Rate / hour</th>
                  </tr></thead>
                  <tbody>{MALAYSIA_DESTINATIONS.map((destination) => (
                    <tr key={destination} className="bg-[var(--color-charcoal)]">
                      <th scope="row" className="border border-[var(--color-primary)] px-2 py-2 text-left font-semibold text-white">{MALAYSIA_DESTINATION_LABEL[destination]}</th>
                      <td className="border border-[var(--color-primary)] p-1.5">
                        <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} minimum booking hours`} inputSize="sm" inputMode="decimal"
                          placeholder="General rates" value={rates.malaysia[destination].minHours}
                          onChange={(event) => setMalaysia(destination, 'minHours', event.target.value.replace(/[^\d.]/g, ''))} />
                      </td>
                      <td className="border border-[var(--color-primary)] p-1.5">
                        <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} rate per hour`} inputSize="sm" inputMode="decimal"
                          placeholder="General rates" value={rates.malaysia[destination].rate}
                          onChange={(event) => setMalaysia(destination, 'rate', event.target.value.replace(/[^\d.]/g, ''))} />
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </FollowGeneralSection>
          </>}
      </div>
    </Dialog>
  );
}

export default function AccountMasterRatesTab() {
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<CustomerAccount | null>(null);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const [periodDraft, setPeriodDraft] = useState<AccountMasterRatePeriod | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const accounts = useQuery<AccountListResponse>({
    queryKey: ['limousine-accounts', 'master-rates'],
    queryFn: async () => readJson(await fetch('/api/limousine/accounts?withMasterRates=true')),
  });
  const periods = useQuery<PeriodListResponse>({
    queryKey: ['limousine-account-master-rates', selectedAccount?.id],
    queryFn: async () => readJson(await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount!.id)}/master-rates`)),
    enabled: Boolean(selectedAccount),
  });
  const selectedPeriod = useQuery<PeriodDetailsResponse>({
    queryKey: ['limousine-account-master-rate-period', selectedAccount?.id, selectedPeriodId],
    queryFn: async () => readJson(await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount!.id)}/master-rates/${encodeURIComponent(selectedPeriodId!)}`)),
    enabled: Boolean(selectedAccount && selectedPeriodId),
  });
  const queryClient = useQueryClient();

  function chooseAccount(accountId: string) {
    setSelectedAccount(accounts.data?.data.find((account) => account.id === accountId) ?? null);
    setSelectedPeriodId(null);
    setPeriodDraft(null);
    setCreateNotice(null);
  }

  function choosePeriod(periodId: string) {
    setSelectedPeriodId(periodId);
    setPeriodDraft(null);
    setCreateNotice(null);
  }

  function onContractCreated(account: CustomerAccount, periodId: string, uploadWarning: string | null) {
    setSelectedAccount(account);
    setSelectedPeriodId(periodId);
    setPeriodDraft(null);
    setCreateNotice(uploadWarning);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['limousine-accounts', 'master-rates'] }),
      queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates', account.id] }),
      queryClient.invalidateQueries({ queryKey: ENDING_CONTRACTS_QUERY_KEY }),
    ]).catch((error: unknown) => console.error('[account master rates] refresh failed:', error));
  }

  const editorPeriod = periodDraft ?? selectedPeriod.data?.data;

  return (
    <div className="space-y-4">
      <section className="limousine-rates card space-y-4 p-5" aria-labelledby="lj-account-master-rates-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="lj-account-master-rates-heading" className="text-lg font-semibold text-charcoal">Master Contracts</h2>
          <Button type="button" onClick={() => setShowCreateDialog(true)}>Add Master contract</Button>
        </div>
      </section>

      {accounts.isLoading ? <p className="px-5 py-4 text-sm text-neutral-500">Loading accounts...</p>
        : accounts.isError ? <EmptyState bare tone="error" title="Could not load Master contracts" description={accounts.error.message} />
        : accounts.data?.data.length ? (
          <section className="limousine-rates card space-y-4 p-4" aria-label="Existing Master contracts">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="account-master-rate-account" className="label-th">Account</label>
                <select id="account-master-rate-account" className="dashboard-control mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
                  value={selectedAccount?.id ?? ''} onChange={(event) => chooseAccount(event.target.value)}>
                  <option value="">Select an account</option>
                  {accounts.data.data.map((account) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
                </select>
              </div>
              {selectedAccount && (
                <div>
                  <label htmlFor="account-master-rate-period" className="label-th">Active period</label>
                  <select id="account-master-rate-period" className="dashboard-control mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
                    value={selectedPeriodId ?? ''} onChange={(event) => choosePeriod(event.target.value)}>
                    <option value="">Select a Master contract period</option>
                    {(periods.data?.data ?? []).map((period) => (
                      <option key={period.id} value={period.id}>{formatJobDate(period.effectiveFrom)} – {period.effectiveTo ? formatJobDate(period.effectiveTo) : 'Ongoing'}</option>
                    ))}
                  </select>
                </div>
              )}
              {selectedAccount && editorPeriod && (
                <div>
                  <label htmlFor="account-master-rate-credits" className="label-th">Limousine Credits</label>
                  <input id="account-master-rate-credits" inputMode="numeric" placeholder="0" aria-describedby="account-master-rate-credits-note"
                    className="dashboard-control mt-1 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm tabular-nums text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
                    value={editorPeriod.credits == null ? '' : String(editorPeriod.credits)}
                    onChange={(event) => setPeriodDraft({ ...editorPeriod, credits: parseCreditsInput(event.target.value) })} />
                  <p id="account-master-rate-credits-note" className="mt-1 text-xs text-neutral-500 tabular-nums">
                    {editorPeriod.creditsUsed ?? 0} used · {editorPeriod.creditsReserved ?? 0} held · {creditsRemaining(editorPeriod)} left. Saved with the Master contract.
                  </p>
                </div>
              )}
            </div>
            {createNotice && <p role="alert" className="text-sm text-[var(--color-warning)]">{createNotice}</p>}
            {selectedAccount && periods.isLoading && <p className="text-sm text-neutral-500">Loading rate periods...</p>}
            {selectedAccount && periods.isError && <p role="alert" className="text-sm text-[var(--color-danger)]">{periods.error.message}</p>}
            {selectedPeriod.isLoading && selectedPeriodId && <p className="text-sm text-neutral-500">Loading period rates...</p>}
            {selectedPeriod.isError && selectedPeriodId && <p role="alert" className="text-sm text-[var(--color-danger)]">{selectedPeriod.error.message}</p>}
            {editorPeriod && selectedAccount && <MasterRateEditor key={editorPeriod.id} accountId={selectedAccount.id} period={editorPeriod} onChange={setPeriodDraft} />}
          </section>
        ) : <p className="px-5 py-4 text-sm text-neutral-500">No master contracts yet.</p>}

      {showCreateDialog && <MasterContractDialog onClose={() => setShowCreateDialog(false)} onCreated={onContractCreated} />}
    </div>
  );
}
