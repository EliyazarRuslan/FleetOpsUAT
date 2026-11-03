'use client';

import MultiSelect from '@/components/ui/MultiSelect';
import { useRoles, roleLabel } from '../_lib/useRoles';
import { pickableRoles } from '../_lib/roleDefaults';

interface RolePickerProps {
  value: string[];
  onChange: (roles: string[]) => void;
  /** Disable all toggles (e.g. while a mutation is pending). */
  disabled?: boolean;
}

/**
 * Multi-role picker — GB CRM-style chip multi-select with a filterable
 * dropdown. At least one role must stay selected (MultiSelect requireOne).
 */
export default function RolePicker({ value, onChange, disabled }: RolePickerProps) {
  const { roles } = useRoles();
  // Hidden built-ins stay visible on users who already hold them so the
  // selection isn't silently unrepresentable; nobody else is offered them.
  const options = pickableRoles(roles, value).map((r) => ({ value: r.key, label: roleLabel(r) }));

  return (
    <MultiSelect
      className="mt-1"
      options={options}
      value={value}
      onChange={onChange}
      disabled={disabled}
      requireOne
      placeholder="Search roles…"
      aria-label="Roles"
    />
  );
}
