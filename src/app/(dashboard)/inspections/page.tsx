'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import PhotoUpload from '@/components/ui/PhotoUpload';

interface Inspection {
  id: number;
  vehicle_assetnum: string;
  vehicle_regno: string;
  inspection_type: string;
  status: string;
  inspection_date: string;
  mileage_reading: number | null;
  fuel_level: string | null;
  exterior_condition: string | null;
  interior_condition: string | null;
  functionality_check: string | null;
  tire_condition: string | null;
  safety_equipment: string | null;
  overall_notes: string | null;
  customer_acknowledged: boolean;
  inspector_name: string | null;
}

function conditionBadge(val: string | null): React.ReactNode {
  if (!val) return <span className="text-neutral-300">—</span>;
  if (val === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-600 font-medium" title="Pass">
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
        Pass
      </span>
    );
  }
  if (val === 'fail') {
    return (
      <span className="inline-flex items-center gap-1 text-red-600 font-medium" title="Fail">
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
        Fail
      </span>
    );
  }
  return <span className="text-neutral-500">{val}</span>;
}

function statusColor(status: string): string {
  if (status === 'submitted') return 'bg-emerald-100 text-emerald-700';
  if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
  if (status === 'draft') return 'bg-neutral-100 text-neutral-600';
  return 'bg-sky-100 text-sky-700';
}

const TYPES = [
  { value: 'pre_rental', label: 'Pre-Rental' },
  { value: 'post_rental', label: 'Post-Rental' },
  { value: 'ad_hoc', label: 'Ad-Hoc' },
  { value: 'periodic', label: 'Periodic' },
];

const FUEL_LEVELS = [
  { value: 'full', label: 'Full' },
  { value: 'three_quarter', label: '3/4' },
  { value: 'half', label: '1/2' },
  { value: 'quarter', label: '1/4' },
  { value: 'empty', label: 'Empty' },
];

export default function InspectionsPage() {
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [inspType, setInspType] = useState('pre_rental');
  const [mileage, setMileage] = useState('');
  const [fuel, setFuel] = useState('');
  const [exterior, setExterior] = useState<string | null>(null);
  const [interior, setInterior] = useState<string | null>(null);
  const [funcCheck, setFuncCheck] = useState<string | null>(null);
  const [tyres, setTyres] = useState<string | null>(null);
  const [safety, setSafety] = useState<string | null>(null);
  const [inspNotes, setInspNotes] = useState('');
  const [createdId, setCreatedId] = useState<number | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Inspection[] }>({
    queryKey: ['inspections'],
    queryFn: async () => {
      const res = await fetch('/api/inspections');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
    retry: 1,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/inspections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['inspections'] });
      setCreatedId(resp.data?.id ?? null);
      // Keep form open for photo upload after creation
    },
  });

  function resetForm() {
    setShowCreate(false); setCreatedId(null);
    setVehicleNumber(''); setInspType('pre_rental'); setMileage(''); setFuel('');
    setExterior(null); setInterior(null); setFuncCheck(null); setTyres(null); setSafety(null);
    setInspNotes('');
  }

  const inspections = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Inspections"
        title="Vehicle inspections"
        description={`${inspections.length} inspection records`}
        actions={
          <button
            onClick={() => setShowCreate(true)}
            className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            + New Inspection
          </button>
        }
      />

      {showCreate && (
        <div className="card p-5 space-y-5">
          <h3 className="text-sm font-semibold text-charcoal">
            {createdId ? 'Inspection Created — Add Photos' : 'New Vehicle Inspection'}
          </h3>

          {!createdId ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate({
                  vehicleNumber,
                  inspectionType: inspType,
                  mileageReading: mileage ? parseInt(mileage) : undefined,
                  fuelLevel: fuel || undefined,
                  exteriorCondition: exterior,
                  interiorCondition: interior,
                  functionalityCheck: funcCheck,
                  tireCondition: tyres,
                  safetyEquipment: safety,
                  overallNotes: inspNotes || undefined,
                });
              }}
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="label-th">Vehicle Number *</label>
                  <input type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
                </div>
                <div>
                  <label className="label-th">Inspection Type *</label>
                  <select value={inspType} onChange={(e) => setInspType(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none">
                    {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-th">Mileage (km)</label>
                  <input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} placeholder="e.g. 45230" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
                </div>
                <div>
                  <label className="label-th">Fuel Level</label>
                  <select value={fuel} onChange={(e) => setFuel(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none">
                    <option value="">Select...</option>
                    {FUEL_LEVELS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                </div>
              </div>

              {/* Checklist */}
              <div>
                <p className="label-th mb-2">Condition Checklist</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    { label: 'Exterior', val: exterior, set: setExterior },
                    { label: 'Interior', val: interior, set: setInterior },
                    { label: 'Functionality', val: funcCheck, set: setFuncCheck },
                    { label: 'Tyres', val: tyres, set: setTyres },
                    { label: 'Safety Equipment', val: safety, set: setSafety },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-neutral-200 p-3">
                      <p className="text-xs font-medium text-neutral-600 mb-2">{item.label}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => item.set('pass')}
                          className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold ${item.val === 'pass' ? 'bg-emerald-100 text-emerald-700 ring-2 ring-emerald-500' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100'}`}
                        >
                          Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => item.set('fail')}
                          className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold ${item.val === 'fail' ? 'bg-red-100 text-red-700 ring-2 ring-red-500' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100'}`}
                        >
                          Fail
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="label-th">Notes</label>
                <textarea value={inspNotes} onChange={(e) => setInspNotes(e.target.value)} rows={3} placeholder="Damage observations, special conditions..." className="mt-1 w-full rounded-xl border border-neutral-200 px-3 py-2 text-sm focus:border-charcoal focus:outline-none" />
              </div>

              {createMutation.isError && <p className="text-xs text-red-600">{createMutation.error.message}</p>}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <button type="button" onClick={resetForm} className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={createMutation.isPending} className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{createMutation.isPending ? 'Submitting...' : 'Submit Inspection'}</button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <p className={`text-sm font-medium ${createMutation.data?.data?.hasFails ? 'text-red-600' : 'text-emerald-600'}`}>
                Inspection #{createdId} {createMutation.data?.data?.hasFails ? 'submitted with failures' : 'passed'} for {vehicleNumber}.
              </p>

              {createMutation.data?.data?.hasFails && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <p className="text-sm font-medium text-red-700">Inspection has failed checks</p>
                  <p className="text-xs text-red-600 mt-1">If damage found, report it for workshop/recovery action.</p>
                  <a
                    href="/recoveries"
                    className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                  >
                    Report Damage / Breakdown
                  </a>
                </div>
              )}

              <p className="text-xs text-neutral-500">Upload evidence photos below.</p>
              <PhotoUpload
                vehicleId={undefined}
                category="inspection"
                invalidateKeys={[['inspections']]}
              />
              <button onClick={resetForm} className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800">Done</button>
            </div>
          )}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : isError ? (
          <EmptyState
            tone="error"
            title="Couldn't load inspections"
            description="The inspections service is unavailable."
            action={
              <button
                onClick={() => refetch()}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
              >
                Retry
              </button>
            }
          />
        ) : inspections.length === 0 ? (
          <EmptyState title="No inspections yet" description="Inspection records from GBCR Platform will appear here." />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Vehicle</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Type</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Date</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Inspector</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Mileage</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Exterior</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Function</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Tyres</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {inspections.map((i) => (
                    <tr key={i.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3"><div className="font-semibold text-charcoal">{i.vehicle_regno || i.vehicle_assetnum}</div></td>
                      <td className="px-4 py-3"><span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">{i.inspection_type.replace(/_/g, ' ')}</span></td>
                      <td className="px-4 py-3 text-neutral-500 text-xs">{new Date(i.inspection_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <td className="px-4 py-3 text-neutral-600">{i.inspector_name ?? '—'}</td>
                      <td className="px-4 py-3 text-neutral-600">{i.mileage_reading?.toLocaleString() ?? '—'}</td>
                      <td className="px-4 py-3">{conditionBadge(i.exterior_condition)}</td>
                      <td className="px-4 py-3">{conditionBadge(i.functionality_check)}</td>
                      <td className="px-4 py-3">{conditionBadge(i.tire_condition)}</td>
                      <td className="px-4 py-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(i.status)}`}>{i.status.replace(/_/g, ' ')}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-neutral-100">
              {inspections.map((i) => (
                <div key={i.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal">{i.vehicle_regno || i.vehicle_assetnum}</p>
                      <p className="text-xs text-neutral-500 truncate">{i.inspector_name ?? '—'}</p>
                    </div>
                    <span className={`shrink-0 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(i.status)}`}>
                      {i.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                      {i.inspection_type.replace(/_/g, ' ')}
                    </span>
                    <span>{new Date(i.inspection_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</span>
                    {i.mileage_reading && <span>{i.mileage_reading.toLocaleString()} km</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <span className="text-neutral-400">Ext:</span> {conditionBadge(i.exterior_condition)}
                    <span className="text-neutral-400">Fn:</span> {conditionBadge(i.functionality_check)}
                    <span className="text-neutral-400">Tyre:</span> {conditionBadge(i.tire_condition)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
