'use client';

import { useState, useEffect, useRef, useId } from 'react';
import { useJobCreate } from '@/hooks/useJobMutation';
import Dialog from '@/components/ui/Dialog';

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
  const [customer, setCustomer] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState<{ code: string; name: string }[]>([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerRef = useRef<HTMLDivElement>(null);
  const createJob = useJobCreate();
  const jobTypeId = useId();
  const priorityId = useId();
  const driverTypeId = useId();
  const titleId = useId();
  const customerId = useId();
  const vehicleNumberId = useId();
  const replacementVehicleId = useId();
  const scheduledTimeId = useId();
  const picId = useId();

  // Customer search
  useEffect(() => {
    if (customerSearch.length < 2) { setCustomerResults([]); return; }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/customers?q=${encodeURIComponent(customerSearch)}&limit=10`);
        const json = await res.json();
        if (json.success) setCustomerResults(json.data);
      } catch { /* ignore */ }
    }, 300);
    return () => clearTimeout(timer);
  }, [customerSearch]);

  // Click outside to close dropdown
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (customerRef.current && !customerRef.current.contains(e.target as Node)) setShowCustomerDropdown(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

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
        customerName: customer || undefined,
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
          setCustomer('');
          setCustomerSearch('');
          onClose();
        },
      },
    );
  }

  const inputCls = "h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none";
  const labelCls = "label-th";

  return (
    <Dialog isOpen={isOpen} onClose={onClose} variant="sheet-bottom" ariaLabel="New job">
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
                <label htmlFor={jobTypeId} className={labelCls}>Job Type</label>
                <select id={jobTypeId} value={jobType} onChange={(e) => setJobType(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {JOB_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={priorityId} className={labelCls}>Priority</label>
                <select id={priorityId} value={priority} onChange={(e) => setPriority(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={driverTypeId} className={labelCls}>Driver Type</label>
                <select id={driverTypeId} value={driverType} onChange={(e) => setDriverType(e.target.value)} className={`mt-1 ${inputCls}`}>
                  {DRIVER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={titleId} className={labelCls}>Title</label>
                <input id={titleId} type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Job description…" className={`mt-1 ${inputCls}`} />
              </div>
              <div ref={customerRef} className="relative">
                <label htmlFor={customerId} className={labelCls}>Customer / Company</label>
                <input
                  id={customerId}
                  type="text"
                  value={customer || customerSearch}
                  onChange={(e) => { setCustomer(''); setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
                  onFocus={() => customerSearch.length >= 2 && setShowCustomerDropdown(true)}
                  placeholder="Search customer…"
                  className={`mt-1 ${inputCls}`}
                />
                {showCustomerDropdown && customerResults.length > 0 && (
                  <div className="absolute z-50 mt-1 w-full rounded-xl border border-neutral-200 bg-white shadow-lg max-h-48 overflow-y-auto">
                    {customerResults.map((c) => (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => { setCustomer(c.name); setCustomerSearch(''); setShowCustomerDropdown(false); }}
                        className="w-full px-3 py-2 text-left text-sm hover:bg-neutral-50 border-b border-neutral-50 last:border-0"
                      >
                        <span className="font-medium text-charcoal">{c.name}</span>
                        <span className="ml-2 text-xs text-neutral-400">{c.code}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={vehicleNumberId} className={labelCls}>Vehicle Number</label>
                <input id={vehicleNumberId} type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className={`mt-1 ${inputCls}`} />
              </div>
              <div>
                <label htmlFor={replacementVehicleId} className={labelCls}>Replacement Vehicle</label>
                <input id={replacementVehicleId} type="text" value={replacementVehicle} onChange={(e) => setReplacementVehicle(e.target.value.toUpperCase())} placeholder="Optional" className={`mt-1 ${inputCls}`} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={scheduledTimeId} className={labelCls}>Scheduled Time</label>
                <input id={scheduledTimeId} type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`mt-1 ${inputCls}`} />
              </div>
              <div>
                <label htmlFor={picId} className={labelCls}>PIC / Coordinator</label>
                <input id={picId} type="text" value={pic} onChange={(e) => setPic(e.target.value)} placeholder="e.g. Jackson" className={`mt-1 ${inputCls}`} />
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
              className="min-h-11 rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="new-job-form"
              disabled={createJob.isPending}
              className="min-h-11 rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              {createJob.isPending ? 'Creating…' : 'Create Job'}
            </button>
          </div>
    </Dialog>
  );
}
