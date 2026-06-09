'use client';

import { ROLES, humanizeRole } from '../_lib/types';

interface RolePickerProps {
  value: string[];
  onChange: (roles: string[]) => void;
  /** Disable all toggles (e.g. while a mutation is pending). */
  disabled?: boolean;
}

/**
 * Multi-role picker rendered as chip toggles over ROLES.
 * At least one role must stay selected — deselecting the last one is a no-op.
 */
export default function RolePicker({ value, onChange, disabled }: RolePickerProps) {
  const toggle = (role: string) => {
    if (disabled) return;
    const selected = value.includes(role);
    if (selected) {
      // Keep at least one role selected.
      if (value.length === 1) return;
      onChange(value.filter((r) => r !== role));
    } else {
      onChange([...value, role]);
    }
  };

  return (
    <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Roles">
      {ROLES.map((role) => {
        const selected = value.includes(role);
        const lockedOn = selected && value.length === 1;
        return (
          <button
            key={role}
            type="button"
            onClick={() => toggle(role)}
            disabled={disabled || lockedOn}
            aria-pressed={selected}
            title={lockedOn ? 'At least one role is required' : undefined}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
              selected
                ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-dark)]'
                : 'border-neutral-200 bg-white text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]'
            }`}
          >
            {humanizeRole(role)}
          </button>
        );
      })}
    </div>
  );
}
