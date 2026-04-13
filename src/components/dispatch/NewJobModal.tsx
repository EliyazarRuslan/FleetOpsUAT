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

  const inputCls = "h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none";
  const labelCls = "text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400";

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} />
      <div className="fixed inset-x-0 bottom-0 top-0 sm:inset-0 z-50 flex sm:items-center sm:justify-center sm:p-4">
        <div
          className="w-full sm:max-w-lg sm:max-h-[90vh] overflow-y-auto bg-white shadow-2xl rounded-t-2xl sm:rounded-2xl flex flex-col mt-auto sm:mt-0"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-100 bg-white px-5 py-4">
            <h2 className="text-lg font-semibold text-charcoal">New Job</h2>
            <button
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <form id="new-job-form" onSubmit={handleSubmit} className="flex-1 space-y-4 px-5 py-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelCls}>Job Type</label>
                <select value={jobType} onChange={(e) => setJobType(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {JOB_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Priority</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Driver Type</label>
                <select value={driverType} onChange={(e) => setDriverType(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {DRIVER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className={labelCls}>Title</label>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Job description…" className={`mt-1 ${inputCls}`} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Vehicle Number</label>
                <input type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className={`mt-1 ${inputCls}`} />
              </div>
              <div>
                <label className={labelCls}>Replacement Vehicle</label>
                <input type="text" value={replacementVehicle} onChange={(e) => setReplacementVehicle(e.target.value.toUpperCase())} placeholder="Optional" className={`mt-1 ${inputCls}`} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Scheduled Time</label>
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`mt-1 ${inputCls}`} />
              </div>
              <div>
                <label className={labelCls}>PIC / Coordinator</label>
                <input type="text" value={pic} onChange={(e) => setPic(e.target.value)} placeholder="e.g. Jackson" className={`mt-1 ${inputCls}`} />
              </div>
            </div>

            {createJob.isError && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{createJob.error.message}</p>
            )}
          </form>

          <div className="sticky bottom-0 z-10 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-neutral-100 bg-white px-5 py-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="new-job-form"
              disabled={createJob.isPending}
              className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              {createJob.isPending ? 'Creating…' : 'Create Job'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
