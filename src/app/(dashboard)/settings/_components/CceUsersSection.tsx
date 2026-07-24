'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner, TableRowSkeleton } from './skeletons';

interface CceUserRow {
  id: number;
  fullName: string;
  cce: string | null;
  email: string | null;
  mobile: string | null;
  workPhone: string | null;
  active: number;
}

interface CceForm {
  fullName: string;
  cce: string;
  email: string;
  mobile: string;
  workPhone: string;
}

const EMPTY_FORM: CceForm = { fullName: '', cce: '', email: '', mobile: '', workPhone: '' };

const FIELDS: { key: keyof CceForm; label: string; type?: string; required?: boolean; placeholder?: string }[] = [
  { key: 'fullName', label: 'Full Name', required: true, placeholder: 'e.g. Tan Wei Ming' },
  { key: 'cce', label: 'CCE', placeholder: 'CCE code / name' },
  { key: 'email', label: 'Email', type: 'email', placeholder: 'name@goldbellcorp.com' },
  { key: 'mobile', label: 'Mobile', type: 'tel', placeholder: '+65 9xxx xxxx' },
  { key: 'workPhone', label: 'Work Phone', type: 'tel', placeholder: '+65 6xxx xxxx' },
];

const inputClass = 'h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

function FieldGrid({ form, onChange, idPrefix }: { form: CceForm; onChange: (k: keyof CceForm, v: string) => void; idPrefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.key} className={f.key === 'fullName' ? 'sm:col-span-2' : ''}>
          <label htmlFor={`${idPrefix}-${f.key}`} className="label-th block mb-1">
            {f.label}{f.required && <span className="ml-0.5 text-red-500">*</span>}
          </label>
          <input
            id={`${idPrefix}-${f.key}`}
            aria-label={f.label}
            type={f.type ?? 'text'}
            value={form[f.key]}
            onChange={(e) => onChange(f.key, e.target.value)}
            placeholder={f.placeholder}
            className={inputClass}
          />
        </div>
      ))}
    </div>
  );
}

/** CRUD roster of CCE users (Full Name, CCE, Email, Mobile, Work Phone). */
export default function CceUsersSection() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState<CceForm>(EMPTY_FORM);
  const [editRow, setEditRow] = useState<CceUserRow | null>(null);
  const [editForm, setEditForm] = useState<CceForm>(EMPTY_FORM);
  const [confirmRemove, setConfirmRemove] = useState<CceUserRow | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: CceUserRow[]; error?: string }>({
    queryKey: ['cce-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/cce-users');
      if (!res.ok) throw new Error('Failed to load CCE users');
      return res.json();
    },
  });

  const createUser = useMutation({
    mutationFn: async (form: CceForm) => {
      const res = await fetch('/api/settings/cce-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      setAddForm(EMPTY_FORM);
      setShowAdd(false);
    },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, form }: { id: number; form: CceForm }) => {
      const res = await fetch(`/api/settings/cce-users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      setEditRow(null);
    },
  });

  const removeUser = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/cce-users/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cce-users'] });
      setConfirmRemove(null);
    },
  });

  const users = useMemo(() => data?.data ?? [], [data]);
  const errorMsg = isError ? (error instanceof Error ? error.message : 'Failed to load CCE users') : data?.error ?? null;

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toUpperCase();
    if (!needle) return users;
    return users.filter((u) => `${u.fullName} ${u.email ?? ''}`.toUpperCase().includes(needle));
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when users/search change
  }, [users, search]);

  const startEdit = (row: CceUserRow) => {
    setEditRow(row);
    setEditForm({
      fullName: row.fullName ?? '',
      cce: row.cce ?? '',
      email: row.email ?? '',
      mobile: row.mobile ?? '',
      workPhone: row.workPhone ?? '',
    });
  };

  const handleAdd = (e: React.FormEvent) => {
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics (same pattern as the edit form below)
    e.preventDefault();
    if (!addForm.fullName.trim()) return;
    createUser.mutate(addForm);
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="CCE"
      description={<>Manage CCE users — the customer care executives referenced across Fleet (CCE owner, assignments, dispatch). Removing a user hides them from pickers; historical records stay intact.</>}
      actions={
        <Button variant="primary" onClick={() => { setShowAdd((v) => !v); setAddForm(EMPTY_FORM); }}>
          {showAdd ? 'Close' : '+ Add CCE User'}
        </Button>
      }
      toolbar={
        <div className="w-full sm:max-w-xs">
          <Input
            inputSize="sm"
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search CCE users"
          />
        </div>
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAdd && (
        <form onSubmit={handleAdd} className="card p-4 space-y-3">
          <FieldGrid form={addForm} onChange={(k, v) => setAddForm((f) => ({ ...f, [k]: v }))} idPrefix="cce-add" />
          {createUser.isError && <p className="text-xs text-red-600">{createUser.error.message}</p>}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={createUser.isPending || addForm.fullName.trim().length === 0} loading={createUser.isPending}>
              {createUser.isPending ? 'Adding…' : 'Create'}
            </Button>
            <Button type="button" variant="outline" onClick={() => { setShowAdd(false); setAddForm(EMPTY_FORM); }} disabled={createUser.isPending}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading CCE users">
            {Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} cols={6} />)}
          </div>
        </div>
      ) : users.length === 0 ? (
        <EmptyState title="No CCE users yet" description="Add one above to build the CCE roster." />
      ) : (
        <div className="card overflow-hidden p-0">
          {/* Mobile list */}
          <ul className="md:hidden divide-y divide-neutral-100">
            {filteredUsers.map((u) => (
              <li key={u.id} className="px-4 py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-charcoal text-sm">{u.fullName}</span>
                  <div className="flex shrink-0 gap-1.5">
                    <button type="button" onClick={() => startEdit(u)} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50">Edit</button>
                    <button type="button" onClick={() => setConfirmRemove(u)} className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100">Remove</button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
                  {u.cce && <span>CCE: {u.cce}</span>}
                  {u.email && <span>{u.email}</span>}
                  {u.mobile && <span>M: {u.mobile}</span>}
                  {u.workPhone && <span>W: {u.workPhone}</span>}
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-4 py-3 text-left label-th">Full Name</th>
                  <th className="px-4 py-3 text-left label-th">CCE</th>
                  <th className="px-4 py-3 text-left label-th">Email</th>
                  <th className="px-4 py-3 text-left label-th">Mobile</th>
                  <th className="px-4 py-3 text-left label-th">Work Phone</th>
                  <th className="px-4 py-3 text-right label-th w-32">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-neutral-50/50">
                    <td className="px-4 py-2.5 font-semibold text-charcoal">{u.fullName}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{u.cce || <span className="text-neutral-300">—</span>}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{u.email || <span className="text-neutral-300">—</span>}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{u.mobile || <span className="text-neutral-300">—</span>}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{u.workPhone || <span className="text-neutral-300">—</span>}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" onClick={() => startEdit(u)} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Edit</button>
                        <button type="button" onClick={() => setConfirmRemove(u)} className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500">Remove</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit dialog */}
      <Dialog
        isOpen={editRow !== null}
        onClose={updateUser.isPending ? () => {} : () => setEditRow(null)}
        variant="modal"
        ariaLabel="Edit CCE user"
        blockBackdropClose={updateUser.isPending}
      >
        {editRow && (
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
          <form
            onSubmit={(e) => { e.preventDefault(); if (editForm.fullName.trim()) updateUser.mutate({ id: editRow.id, form: editForm }); }}
            className="p-6 space-y-4 w-[min(92vw,32rem)]"
          >
            <h3 className="text-base font-semibold text-charcoal">Edit CCE user</h3>
            <FieldGrid form={editForm} onChange={(k, v) => setEditForm((f) => ({ ...f, [k]: v }))} idPrefix="cce-edit" />
            {updateUser.isError && <p className="text-xs text-red-600">{updateUser.error.message}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditRow(null)} disabled={updateUser.isPending}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={updateUser.isPending || editForm.fullName.trim().length === 0} loading={updateUser.isPending}>
                {updateUser.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Remove confirm */}
      <Dialog
        isOpen={confirmRemove !== null}
        onClose={removeUser.isPending ? () => {} : () => setConfirmRemove(null)}
        variant="modal"
        ariaLabel="Remove CCE user"
        blockBackdropClose={removeUser.isPending}
      >
        {confirmRemove && (
          <div className="p-6">
            <h3 className="text-base font-semibold text-charcoal">Remove CCE user?</h3>
            <p className="mt-2 text-xs text-neutral-600">
              <span className="font-semibold text-charcoal">{confirmRemove.fullName}</span> will be hidden from CCE pickers. Existing records referencing this CCE stay untouched.
            </p>
            {removeUser.isError && <p className="mt-3 text-xs text-red-600">{removeUser.error?.message}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmRemove(null)} disabled={removeUser.isPending}>Cancel</Button>
              <Button variant="destructive" onClick={() => removeUser.mutate(confirmRemove.id)} disabled={removeUser.isPending} loading={removeUser.isPending}>
                {removeUser.isPending ? 'Removing…' : 'Remove'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </SettingsSection>
  );
}
