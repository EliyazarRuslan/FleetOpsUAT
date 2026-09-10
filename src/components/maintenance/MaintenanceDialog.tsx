"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { buttonClass } from "./formFields";

/** Native top layer keeps form controls above the floating assistant on phones. */
export default function MaintenanceDialog({
  title,
  saving,
  onClose,
  children,
}: {
  title: string;
  saving: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-lg border border-warm-border bg-surface-raised p-0 text-charcoal shadow-overlay backdrop:bg-charcoal/40"
    >
      <div className="flex items-center justify-between gap-3 border-b border-warm-border px-5 py-4">
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        <button
          type="button"
          className={buttonClass}
          disabled={saving}
          onClick={onClose}
          aria-label="Close maintenance form"
        >
          Close
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
