'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { ErrorBanner } from './skeletons';

type VendorType = 'WORKSHOP' | 'TOW' | 'WASH' | 'ONSITE';

interface Vendor {
  id: string;
  vendorType: VendorType;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  services: string | null;
  active: boolean;
}

const TYPE_TABS: { value: VendorType; label: string }[] = [
  { value: 'WORKSHOP', label: 'Workshop' },
  { value: 'TOW', label: 'Tow' },
  { value: 'WASH', label: 'Wash' },
  { value: 'ONSITE', label: 'Onsite' },
];

interface VendorForm {
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  services: string;
  active: boolean;
}

const EMPTY_FORM: VendorForm = {
  name: '', contactPerson: '', phone: '', email: '', address: '', services: '', active: true,
};

/** Unified vendor master data (Module H) — Workshop / Tow / Wash / Onsite. */
export default function VendorsSection() {
  const queryClient = useQueryClient();
  const [activeType, setActiveType] = useState<VendorType>('WORKSHOP');
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<VendorForm>(EMPTY_FORM);
  const [confirmRemove, setConfirmRemove] = useState<Vendor | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Vendor[]; error?: string }>({
    queryKey: ['vendors', 'all'],
    queryFn: async () => {
      const res = await fetch('/api/vendors?active=all');
      if (!res.ok) throw new Error('Failed to load vendors');
      return res.json();
    },
  });

  const vendors = useMemo(
    () => (data?.data ?? []).filter((v) => v.vendorType === activeType),
    [data, activeType],
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['vendors'] });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        vendorType: activeType,
        email: form.email.trim() || undefined,
      };
      const url = editing ? `/api/vendors/${editing.id}` : '/api/vendors';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Save failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Save failed');
      return json;
    },
    onSuccess: () => {
      toast.success(editing ? 'Vendor updated' : 'Vendor added');
      invalidate();
      setShowForm(false);
      setEditing(null);
      setForm(EMPTY_FORM);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/vendors/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Delete failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Delete failed');
      return json;
    },
    onSuccess: () => {
      toast.success('Vendor deleted');
      invalidate();
      setConfirmRemove(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };
  const openEdit = (v: Vendor) => {
    setEditing(v);
    setForm({
      name: v.name,
      contactPerson: v.contactPerson ?? '',
      phone: v.phone ?? '',
      email: v.email ?? '',
      address: v.address ?? '',
      services: v.services ?? '',
      active: v.active,
    });
    setShowForm(true);
  };

  return (
    <SettingsSection
      eyebrow="Master Data"
      title="Vendors"
      description="Workshop, tow, wash, and onsite vendor master records used across recovery, workshop, and wash workflows."
      actions={<Button onClick={openAdd}>Add vendor</Button>}
      toolbar={
        <div className="flex gap-1.5">
          {TYPE_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setActiveType(t.value)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                activeType === t.value
                  ? 'border-charcoal bg-charcoal text-white'
                  : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    >
      {isError ? (
        <ErrorBanner message={(error as Error)?.message ?? 'Failed to load vendors'} onRetry={refetch} />
      ) : (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/60">
                  <th className="label-th px-4 py-2.5 text-left">Name</th>
                  <th className="label-th px-4 py-2.5 text-left">Contact</th>
                  <th className="label-th px-4 py-2.5 text-left">Phone</th>
                  <th className="label-th px-4 py-2.5 text-left">Services</th>
                  <th className="label-th px-4 py-2.5 text-center">Active</th>
                  <th className="label-th px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-sm text-neutral-400">Loading vendors…</td>
                  </tr>
                ) : vendors.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8">
                      <EmptyState bare title="No vendors" description={`No ${activeType.toLowerCase()} vendors yet. Add one to get started.`} />
                    </td>
                  </tr>
                ) : (
                  vendors.map((v) => (
                    <tr key={v.id} className="hover:bg-neutral-50/50">
                      <td className="px-4 py-2.5 font-medium text-charcoal">{v.name}</td>
                      <td className="px-4 py-2.5 text-neutral-600">{v.contactPerson || '—'}</td>
                      <td className="px-4 py-2.5 text-neutral-600">{v.phone || '—'}</td>
                      <td className="px-4 py-2.5 text-neutral-600 max-w-[220px] truncate" title={v.services ?? ''}>{v.services || '—'}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={cn(
                          'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                          v.active ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-500',
                        )}>
                          {v.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => openEdit(v)} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-charcoal hover:bg-neutral-100">Edit</button>
                          <button type="button" onClick={() => setConfirmRemove(v)} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / edit form */}
      <Dialog
        isOpen={showForm}
        onClose={() => setShowForm(false)}
        size="md"
        ariaLabel={editing ? 'Edit vendor' : 'Add vendor'}
        blockBackdropClose
        header={<h2 className="text-base font-semibold text-charcoal">{editing ? 'Edit vendor' : `Add ${activeType.toLowerCase()} vendor`}</h2>}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <input aria-label="Vendor name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="Contact person">
            <input aria-label="Contact person" value={form.contactPerson} onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="Phone">
            <input aria-label="Phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="Email">
            <input aria-label="Email" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className={inputCls} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address">
              <input aria-label="Address" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className={inputCls} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Services">
              <input aria-label="Services" value={form.services} onChange={(e) => setForm((f) => ({ ...f, services: e.target.value }))} placeholder="e.g. panel, spray, mechanical" className={inputCls} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-charcoal sm:col-span-2">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} className="size-4 rounded border-neutral-300" />
            Active
          </label>
        </div>
      </Dialog>

      {/* Delete confirm */}
      <Dialog
        isOpen={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        size="sm"
        ariaLabel="Delete vendor"
        header={<h2 className="text-base font-semibold text-charcoal">Delete vendor</h2>}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmRemove(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => confirmRemove && removeMutation.mutate(confirmRemove.id)} disabled={removeMutation.isPending}>
              {removeMutation.isPending ? 'Deleting…' : 'Delete'}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-neutral-600">Delete <strong>{confirmRemove?.name}</strong>? This cannot be undone.</p>
      </Dialog>
    </SettingsSection>
  );
}

const inputCls = 'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label-th mb-1 block">{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
    </label>
  );
}
