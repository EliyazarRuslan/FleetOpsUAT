'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useId, useEffect } from 'react';
import PromptDialog from '@/components/ui/PromptDialog';
import PageHeader from '@/components/ui/PageHeader';
import PhotoUpload from '@/components/ui/PhotoUpload';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

interface BreakdownCase {
  id: string;
  vehicleId: string;
  status: string;
  severity: string;
  urgency: string | null;
  summary: string;
  location: string | null;
  towRequired: boolean;
  workshopName: string | null;
  recoveryTeam: string | null;
  towVendor: string | null;
  onsiteVendor: string | null;
  recoveryStatus: string | null;
  appointmentAt: string | null;
  customerName: string | null;
  customerPhone: string | null;
  claimType: string | null;
  assignedTo: number | null;
  assignedCce: string | null;
  reportedAt: string;
  resolvedAt: string | null;
  minutesSinceReport: number;
  vehicle: { vehicleNumber: string; model: string; cceOwner: string | null };
  reportedByUser: { fullName: string } | null;
  assignedToUser: { fullName: string } | null;
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: 'bg-red-100 text-red-700',
  HIGH: 'bg-amber-100 text-amber-700',
  NORMAL: 'bg-sky-100 text-sky-700',
};

const RECOVERY_COLORS: Record<string, string> = {
  DISPATCHED: 'bg-amber-100 text-amber-700',
  ONSITE: 'bg-indigo-100 text-indigo-700',
  RECOVERED: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-neutral-200 text-neutral-500',
};

const RECOVERY_ACTIONS: Record<string, { value: string; label: string }[]> = {
  DISPATCHED: [{ value: 'ONSITE', label: 'Arrived Onsite' }],
  ONSITE: [{ value: 'RECOVERED', label: 'Vehicle Recovered' }],
};

function timeAgo(minutes: number): string {
  if (minutes < 60) return `${minutes}m ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m ago`;
}

export default function RecoveriesPage() {
  const [showReport, setShowReport] = useState(false);
  const [teamPrompt, setTeamPrompt] = useState<{ caseId: string } | null>(null);
  const [workshopPrompt, setWorkshopPrompt] = useState<{ caseId: string; currentValue: string } | null>(null);
  const [picPrompt, setPicPrompt] = useState<{ caseId: string } | null>(null);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [summary, setSummary] = useState('');
  const [severity, setSeverity] = useState('NORMAL');
  const [location, setLocation] = useState('');
  const [towRequired, setTowRequired] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [towVendor, setTowVendor] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWarn, setLookupWarn] = useState('');
  const queryClient = useQueryClient();
  const recVehicleId = useId();
  const recSeverityId = useId();
  const recLocationId = useId();
  const recTowVendorId = useId();
  const recSummaryId = useId();
  const recCustomerNameId = useId();
  const recCustomerPhoneId = useId();
  const recTowRequiredId = useId();

  const { data, isLoading } = useQuery<{ success: boolean; data: BreakdownCase[] }>({
    queryKey: ['breakdowns'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?includeResolved=true');
      return res.json();
    },
    refetchInterval: 15_000,
  });

  // Auto-populate Customer Name from /api/fleet/vehicle-lookup when plate changes.
  useEffect(() => {
    if (!showReport) return;
    const vn = vehicleNumber.trim();
    if (!vn) { setLookupWarn(''); setLookupLoading(false); return; }
    let cancelled = false;
    setLookupLoading(true);
    setLookupWarn('');
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(vn)}`);
        const json = await res.json();
        if (cancelled) return;
        if (json?.success && json.data?.customer) {
          setCustomerName(json.data.customer);
        } else {
          setLookupWarn('No customer found — you can enter manually.');
        }
      } catch {
        if (!cancelled) setLookupWarn('Lookup failed — enter manually.');
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(t); setLookupLoading(false); };
  }, [vehicleNumber, showReport]);

  const reportMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/breakdowns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      setShowReport(false);
      setVehicleNumber(''); setSummary(''); setSeverity('NORMAL'); setLocation('');
      setTowRequired(false); setCustomerName(''); setCustomerPhone(''); setTowVendor('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/breakdowns/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    },
  });

  const cases = data?.data ?? [];
  const openCases = cases.filter((c) => c.status === 'OPEN');
  const resolvedCases = cases.filter((c) => c.status === 'RESOLVED');

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Recoveries"
        title="Breakdown & Recovery"
        description={`${openCases.length} open cases • 15s auto-refresh`}
        actions={
          <Button
            variant="destructive"
            onClick={() => setShowReport(true)}
            icon={
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            }
          >
            Report Breakdown
          </Button>
        }
      />

      {/* Report Form */}
      {showReport && (
        <div className="card border-red-200 bg-red-50/30 p-5">
          <h3 className="text-sm font-semibold text-red-700">Report New Breakdown</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reportMutation.mutate({
                vehicleNumber, summary, severity, location: location || undefined,
                towRequired, customerName: customerName || undefined,
                customerPhone: customerPhone || undefined, towVendor: towVendor || undefined,
              });
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <Input id={recVehicleId} label="Vehicle Plate" required type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" />
              {lookupLoading && <p className="mt-1 text-xs text-neutral-500 flex items-center gap-1"><span className="h-3 w-3 animate-spin rounded-full border-2 border-neutral-400 border-t-transparent" /> Looking up…</p>}
            </div>
            <Select id={recSeverityId} label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)} options={[{ label: 'Normal', value: 'NORMAL' }, { label: 'High', value: 'HIGH' }, { label: 'Critical', value: 'CRITICAL' }]} />
            <Input id={recLocationId} label="Location" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Tuas Checkpoint" />
            <Input id={recTowVendorId} label="Tow Vendor" type="text" value={towVendor} onChange={(e) => setTowVendor(e.target.value)} placeholder="e.g. Fast Tow" />
            <div className="sm:col-span-2">
              <Input id={recSummaryId} label="What Happened?" required type="text" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Brief description of the breakdown" />
            </div>
            <div>
              <Input id={recCustomerNameId} label="Customer Name" type="text" value={customerName} readOnly placeholder={vehicleNumber ? 'Auto-populated from plate' : 'Enter vehicle plate first'} />
              {lookupWarn && <p className="mt-1 text-xs text-amber-600">{lookupWarn}</p>}
            </div>
            <Input id={recCustomerPhoneId} label="Customer Phone" type="text" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="e.g. 91234567" />
            <div className="sm:col-span-2 flex items-center gap-4">
              <label htmlFor={recTowRequiredId} className="min-h-[44px] flex items-center gap-3 cursor-pointer text-sm font-medium text-neutral-700 select-none">
                <input id={recTowRequiredId} type="checkbox" checked={towRequired} onChange={(e) => setTowRequired(e.target.checked)} className="h-5 w-5 rounded border-neutral-300 accent-charcoal cursor-pointer" />
                Tow required
              </label>
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <Button type="submit" variant="destructive" disabled={reportMutation.isPending}>
                {reportMutation.isPending ? 'Reporting...' : 'Report Breakdown'}
              </Button>
              <Button variant="outline" onClick={() => setShowReport(false)}>Cancel</Button>
            </div>
            {reportMutation.isError && <p className="col-span-4 text-xs text-red-500">{reportMutation.error.message}</p>}
          </form>
        </div>
      )}

      {/* Open Cases */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-20"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>
        ) : openCases.length === 0 ? (
          <div className="card flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
              <svg className="h-6 w-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <p className="text-base font-semibold text-charcoal">All clear</p>
              <p className="mt-1 text-sm text-neutral-500">No active recovery cases. {resolvedCases.length > 0 && `${resolvedCases.length} resolved today.`}</p>
            </div>
            <Button variant="outline" onClick={() => setShowReport(true)}>
              Report Breakdown
            </Button>
          </div>
        ) : (
          openCases.map((c) => (
            <div key={c.id} className={`card p-5 ${c.urgency === 'URGENT' ? 'border-red-200 bg-red-50/20' : ''}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-semibold text-charcoal">{c.vehicle.vehicleNumber}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${SEVERITY_COLORS[c.severity]}`}>{c.severity}</span>
                    {c.urgency === 'URGENT' && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">URGENT</span>}
                    {c.towRequired && <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-xs font-semibold text-white">TOW</span>}
                    {c.recoveryStatus && (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${RECOVERY_COLORS[c.recoveryStatus]}`}>
                        {c.recoveryStatus}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-neutral-600">{c.summary}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
                    {c.assignedToUser && <span className="font-semibold text-charcoal">PIC: {c.assignedToUser.fullName}</span>}
                    {c.assignedCce && <span className="font-semibold text-indigo-600">CCE: {c.assignedCce}</span>}
                    {!c.assignedToUser && !c.assignedCce && c.vehicle.cceOwner && <span>CCE: {c.vehicle.cceOwner}</span>}
                    {c.location && <span>Location: {c.location}</span>}
                    {c.customerName && <span>Customer: {c.customerName}</span>}
                    {c.towVendor && <span>Tow: {c.towVendor}</span>}
                    {c.recoveryTeam && <span>Team: {c.recoveryTeam}</span>}
                    {c.onsiteVendor && <span>Vendor: {c.onsiteVendor}</span>}
                    <span className="text-neutral-400">{timeAgo(c.minutesSinceReport)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {/* Primary CTA — context-aware next action */}
                  {c.urgency === 'URGENT' && !c.recoveryTeam ? (
                    <Button size="compact" onClick={() => setTeamPrompt({ caseId: c.id })}>
                      Assign Team
                    </Button>
                  ) : !c.assignedToUser && !c.assignedCce ? (
                    <Button size="compact" onClick={() => setPicPrompt({ caseId: c.id })}>
                      Assign PIC
                    </Button>
                  ) : c.recoveryStatus && (RECOVERY_ACTIONS[c.recoveryStatus] ?? []).length > 0 ? (
                    <Button
                      size="compact"
                      onClick={() => {
                        const action = (RECOVERY_ACTIONS[c.recoveryStatus!] ?? [])[0];
                        if (action) updateMutation.mutate({ id: c.id, payload: { recoveryStatus: action.value } });
                      }}
                    >
                      {(RECOVERY_ACTIONS[c.recoveryStatus] ?? [])[0]?.label ?? 'Progress'}
                    </Button>
                  ) : (
                    <Button
                      size="compact"
                      onClick={() => setWorkshopPrompt({ caseId: c.id, currentValue: c.workshopName ?? '' })}
                    >
                      → Workshop
                    </Button>
                  )}

                  {/* More Actions dropdown */}
                  <details className="relative">
                    <summary className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-50 hover:border-neutral-300 transition-colors list-none [&::-webkit-details-marker]:hidden">
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.75a.75.75 0 110-1.5.75.75 0 010 1.5zM12 12.75a.75.75 0 110-1.5.75.75 0 010 1.5zM12 18.75a.75.75 0 110-1.5.75.75 0 010 1.5z" />
                      </svg>
                    </summary>
                    <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
                      {/* Recovery progress actions (if not already primary CTA) */}
                      {c.recoveryStatus && (RECOVERY_ACTIONS[c.recoveryStatus] ?? []).map((action) => (
                        <button
                          key={action.value}
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 transition-colors"
                          onClick={() => updateMutation.mutate({ id: c.id, payload: { recoveryStatus: action.value } })}
                        >
                          {action.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm text-indigo-700 hover:bg-indigo-50 transition-colors"
                        onClick={() => setPicPrompt({ caseId: c.id })}
                      >
                        {c.assignedToUser ? 'Reassign PIC' : 'Assign PIC'}
                      </button>
                      {c.urgency === 'URGENT' && !c.recoveryTeam && (
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 transition-colors"
                          onClick={() => setTeamPrompt({ caseId: c.id })}
                        >
                          Assign Team
                        </button>
                      )}
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 transition-colors"
                        onClick={() => setWorkshopPrompt({ caseId: c.id, currentValue: c.workshopName ?? '' })}
                      >
                        → Workshop
                      </button>
                      <div className="my-1 border-t border-neutral-100" />
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm text-emerald-700 hover:bg-emerald-50 transition-colors"
                        onClick={() => updateMutation.mutate({ id: c.id, payload: { status: 'RESOLVED' } })}
                      >
                        Resolve
                      </button>
                    </div>
                  </details>
                </div>
              </div>

              {/* Photo upload for evidence */}
              <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
                <a
                  href={`/api/vouchers/${c.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-charcoal hover:bg-neutral-50"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                  Exchange Voucher
                </a>
              </div>

              <div className="mt-3 border-t border-neutral-100 pt-3">
                <p className="label-th mb-2">Evidence Photos</p>
                <PhotoUpload
                  breakdownCaseId={c.id}
                  vehicleId={c.vehicleId}
                  category="breakdown"
                  invalidateKeys={[['breakdowns']]}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {/* Resolved (collapsed) */}
      {resolvedCases.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-400 hover:text-neutral-600">
            {resolvedCases.length} resolved cases
          </summary>
          <div className="mt-3 space-y-2">
            {resolvedCases.slice(0, 20).map((c) => (
              <div key={c.id} className="card flex items-center gap-4 p-4 opacity-60">
                <span className="font-semibold text-charcoal text-sm">{c.vehicle.vehicleNumber}</span>
                <span className="text-xs text-neutral-500 truncate flex-1">{c.summary}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${SEVERITY_COLORS[c.severity]}`}>{c.severity}</span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">RESOLVED</span>
                <span className="text-xs text-neutral-400">{c.resolvedAt ? new Date(c.resolvedAt).toLocaleDateString('en-SG') : ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      <PromptDialog
        isOpen={!!teamPrompt}
        title="Assign Recovery Team"
        description="Enter the name or identifier of the recovery team dispatched to this case."
        label="Recovery Team"
        placeholder="e.g. Team A, Alpha-1"
        onClose={() => setTeamPrompt(null)}
        onSubmit={(value) => {
          if (teamPrompt) {
            updateMutation.mutate({ id: teamPrompt.caseId, payload: { recoveryTeam: value } });
            setTeamPrompt(null);
          }
        }}
      />

      <PromptDialog
        isOpen={!!picPrompt}
        title="Assign PIC (Person In Charge)"
        description="Enter the name of the coordinator/CCE to assign to this breakdown case."
        label="PIC Name"
        placeholder="e.g. Rick, Alice, Effendy"
        onClose={() => setPicPrompt(null)}
        onSubmit={(value) => {
          if (picPrompt) {
            updateMutation.mutate({ id: picPrompt.caseId, payload: { assignedCce: value } });
            setPicPrompt(null);
          }
        }}
      />

      <PromptDialog
        isOpen={!!workshopPrompt}
        title="Send to Workshop"
        description="Mark this case as resolved and route the vehicle to a workshop."
        label="Workshop Name"
        placeholder="e.g. DPS Pandan, Vicom"
        initialValue={workshopPrompt?.currentValue}
        submitLabel="Send"
        onClose={() => setWorkshopPrompt(null)}
        onSubmit={(value) => {
          if (workshopPrompt) {
            updateMutation.mutate({
              id: workshopPrompt.caseId,
              payload: { status: 'RESOLVED', workshopName: value, sendToWorkshop: true },
            });
            setWorkshopPrompt(null);
          }
        }}
      />
    </div>
  );
}
