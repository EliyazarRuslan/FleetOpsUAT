'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import RolePicker from './RolePicker';

const inputCls =
  'mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20';


interface AddUserFormProps {
  onSubmit: (payload: Record<string, unknown>) => void;
  onCancel: () => void;
  isPending: boolean;
  error?: string | null;
}

/** Create-user form. Owns its field state; the parent unmounts it to reset. */
export default function AddUserForm({ onSubmit, onCancel, isPending, error }: AddUserFormProps) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<string[]>(['customer_service']);
  const [password, setPassword] = useState('');

  return (
    <div className="card p-5">
      <h3 className="text-sm font-semibold text-ink">Add New User</h3>
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          firstName: firstName.trim(),
          lastName: lastName.trim() || undefined,
          email: email.trim(),
          phone: phone.trim() || undefined,
          roles,
          password,
        });
      }} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0"><label htmlFor="new-first" className="label-th">First Name *</label><input id="new-first" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputCls} required /></div>
        <div className="min-w-0"><label htmlFor="new-last" className="label-th">Last Name</label><input id="new-last" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputCls} /></div>
        <div className="min-w-0"><label htmlFor="new-email" className="label-th">Email *</label><input id="new-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required /></div>
        <div className="min-w-0"><label htmlFor="new-phone" className="label-th">Contact No</label><input id="new-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} /></div>
        <div className="min-w-0"><label htmlFor="new-password" className="label-th">Password *</label><input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" className={inputCls} required /></div>
        <div className="min-w-0 sm:col-span-2 lg:col-span-3"><span className="label-th">Roles *</span><RolePicker value={roles} onChange={setRoles} disabled={isPending} /></div>
        <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={isPending} loading={isPending}>Create User</Button>
        </div>
        {error && <p className="col-span-full text-xs text-[var(--status-danger-fg)]">{error}</p>}
      </form>
    </div>
  );
}
