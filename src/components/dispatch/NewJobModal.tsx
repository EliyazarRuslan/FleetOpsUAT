'use client';

import { useState } from 'react';
import { useJobCreate } from '@/hooks/useJobMutation';

const JOB_TYPE_OPTIONS = [
  { value: 'OPEN_RENTAL', label: 'Open Rental' },
  { value: 'CLOSE_RENTAL', label: 'Close Rental' },
  { value: 'SERVICING', label: 'Servicing' },
  { value: 'LTA_INSPECTION', label: 'LTA Inspection' },
  { value: 'WORKSHOP_SEND', label: 'Send to Workshop' },
  { value: 'REPLACEMENT_DELIVERY', label: 'Replacement Delivery' },
  { value: 'BREAKDOWN_RESPONSE', label: 'Breakdown Response' },
  { value: 'RECOVERY', label: 'Recovery' },
  { value: 'WASH', label: 'Wash Vehicle' },
  { value: 'EXCHANGE', label: 'Vehicle Exchange' },
  { value: 'COLLECTION', label: 'Collection' },
  { value: 'DELIVERY', label: 'Delivery' },
  { value: 'AD_HOC', label: 'Ad-Hoc Job' },
];

const PRIORITY_OPTIONS = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
];

const DRIVER_TYPE_OPTIONS = [
  { value: '', label: 'No driver needed' },
  { value: 'DRIVER', label: 'Driver (CCR)' },
  { value: 'SELF_DRIVE', label: 'Self Drive' },
  { value: 'TOW', label: 'Tow Vendor' },
  { value: 'WORKSHOP_STAFF', label: 'Workshop Staff' },
];

interface NewJobModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function NewJobModal({ isOpen, onClose }: NewJobModalProps) {
  const [jobType, setJobType] = useState('AD_HOC');
  const [title, setTitle] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [replacementVehicle, setReplacementVehicle] = useState('');
  const [time, setTime] = useState('');
  const [pic, setPic] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [driverType, setDriverType] = useState('');
  const createJob = useJobCreate();

  if (!isOpen) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const today = new Date();
    let scheduledStartAt: string | undefined;
    if (time) {
      const [h, m] = time.split(':').map(Number);
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
      scheduledStartAt = dt.toISOString();
    }

    const jobTitle = title || `${JOB_TYPE_OPTIONS.find(o => o.value === jobType)?.label ?? jobType} — ${vehicleNumber || 'No vehicle'}`;

    createJob.mutate(
      {
        jobType,
        title: jobTitle,
        sourceVehicleNumber: vehicleNumber || undefined,
        replacementVehicleNumber: replacementVehicle || undefined,
        scheduledStartAt,
        coordinatorName: pic || undefined,
        priority,
        driverType: driverType || undefined,
      },
      {
        onSuccess: () => {
          setJobType('AD_HOC');
          setTitle('');
          setVehicleNumber('');
          setReplacementVehicle('');
          setTime('');
          setPic('');
          setPriority('NORMAL');
          setDriverType('');
          onClose();
        },
      },
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-charcoal">New Job</h2>
            <button onClick={onClose} className="text-neutral-400 hover:text-charcoal">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Job Type</label>
                <select value={jobType} onChange={(e) => setJobType(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none">
                  {JOB_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Priority</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none">
                  {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Driver Type</label>
                <select value={driverType} onChange={(e) => setDriverType(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none">
                  {DRIVER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Title</label>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Job description..." className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Vehicle Number</label>
                <input type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Replacement Vehicle</label>
                <input type="text" value={replacementVehicle} onChange={(e) => setReplacementVehicle(e.target.value.toUpperCase())} placeholder="Optional" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Scheduled Time</label>
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">PIC / Coordinator</label>
                <input type="text" value={pic} onChange={(e) => setPic(e.target.value)} placeholder="e.g. Jackson" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={onClose} className="rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50">
                Cancel
              </button>
              <button type="submit" disabled={createJob.isPending} className="rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                {createJob.isPending ? 'Creating...' : 'Create Job'}
              </button>
            </div>

            {createJob.isError && (
              <p className="text-xs text-red-500">{createJob.error.message}</p>
            )}
          </form>
        </div>
      </div>
    </>
  );
}
