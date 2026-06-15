'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { type UserRow } from '../_lib/types';
import RolePicker from './RolePicker';

export interface EditUserPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roles: string[];
  status: 'active' | 'inactive';
}

interface EditUserDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onSubmit: (payload: EditUserPayload) => void;
  isPending: boolean;
  error?: string | null;
  /** Disable status toggle when editing yourself. */
  selfEdit?: boolean;
}

const inputCls =
  'mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

/** Consistent required-field marker shared across every required label. */
const RequiredMark = () => (
  <span aria-hidden="true" className="ml-0.5 font-semibold text-red-500">
    *
  </span>
);

/** Super-admin: edit a user's profile fields, role, and status. */
export default function EditUserDialog({
  target,
  onClose,
  onSubmit,
  isPending,
  error,
  selfEdit,
}: EditUserDialogProps) {
  // Fields seed from `target` once at mount. The parent (UsersSection) renders
  // this dialog with `key={editTarget?.id}`, so it fully remounts per
  // target/open — fresh state without an effect syncing state from props.
  const [firstName, setFirstName] = useState(target?.first_name ?? '');
  const [lastName, setLastName] = useState(target?.last_name ?? '');
  const [email, setEmail] = useState(target?.email ?? '');
  const [phone, setPhone] = useState(target?.phone ?? '');
  const [roles, setRoles] = useState<string[]>(
    target && target.roles.length > 0 ? target.roles : ['customer_service'],
  );
  const [status, setStatus] = useState<'active' | 'inactive'>(
    !target || target.status === 'active' ? 'active' : 'inactive',
  );

  const canSubmit = firstName.trim().length > 0 && email.trim().length > 0 && roles.length > 0 && !isPending;

  const submit = () =>
    onSubmit({ firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), phone: phone.trim(), roles, status });

  return (
    <Dialog
      isOpen={target !== null}
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel="Edit user"
      header={<h3 className="text-sm font-semibold text-charcoal">Edit User</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button size="sm" loading={isPending} disabled={!canSubmit} onClick={submit}>
            Save Changes
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 px-6 py-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="edit-first" className="label-th">First Name<RequiredMark /></label>
          <input id="edit-first" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputCls} required />
        </div>
        <div className="min-w-0">
          <label htmlFor="edit-last" className="label-th">Last Name</label>
          <input id="edit-last" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputCls} />
        </div>
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="edit-email" className="label-th">Email<RequiredMark /></label>
          <input id="edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required />
        </div>
        <div className="min-w-0">
          <label htmlFor="edit-phone" className="label-th">Contact No</label>
          <input id="edit-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
        </div>
        <div className="min-w-0 sm:col-span-2">
          <span className="label-th">Roles<RequiredMark /></span>
          <RolePicker value={roles} onChange={setRoles} disabled={isPending} />
        </div>
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="edit-status" className="label-th">Status</label>
          <select
            id="edit-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
            disabled={selfEdit}
            className={`${inputCls} disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400`}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          {selfEdit && <p className="mt-1 text-xs text-neutral-400">You cannot change your own status.</p>}
        </div>

        {error && <p className="sm:col-span-2 text-xs text-red-600">{error}</p>}
      </div>
    </Dialog>
  );
}
