'use client';

import Button from '@/components/ui/Button';

interface MobileHeaderActionProps {
  onClick: () => void;
  disabled?: boolean;
  /** Accessible name — the control is icon-only. */
  label: string;
  children: React.ReactNode;
}

/**
 * Icon-only trailing action for MobileHeader (Refresh, Sign out). Square 44px
 * hit area per DESIGN.md §10, kept visually light via the ghost variant.
 */
export default function MobileHeaderAction({
  onClick,
  disabled = false,
  label,
  children,
}: MobileHeaderActionProps) {
  return (
    <Button
      variant="ghost"
      size="md"
      className="size-11 shrink-0 p-0"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </Button>
  );
}
