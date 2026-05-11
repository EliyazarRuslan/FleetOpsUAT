'use client';

import React from 'react';
import Dialog from './Dialog';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}

/**
 * Backwards-compatible Modal wrapper.
 * Delegates to Dialog internally for consistent behaviour (focus trap, inert, scroll lock).
 */

const sizeMap: Record<NonNullable<ModalProps['size']>, 'sm' | 'md' | 'lg' | 'xl'> = {
  sm: 'sm',
  md: 'md',
  lg: 'lg',
  xl: 'xl',
};

export default function Modal({
  open,
  onClose,
  title,
  size = 'md',
  children,
}: ModalProps) {
  const headerContent = title ? (
    <h2 className="text-base font-semibold text-neutral-900">{title}</h2>
  ) : undefined;

  return (
    <Dialog
      isOpen={open}
      onClose={onClose}
      variant="sheet-bottom"
      size={sizeMap[size]}
      header={headerContent}
    >
      <div className="px-6 py-5">
        {children}
      </div>
    </Dialog>
  );
}
