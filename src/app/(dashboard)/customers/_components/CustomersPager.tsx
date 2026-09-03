'use client';

import Button from '@/components/ui/Button';
import type { CustomersMeta } from './types';

interface CustomersPagerProps {
  page: number;
  limit: number;
  meta: CustomersMeta;
  onPage: (update: (page: number) => number) => void;
}

interface PagerControlsProps {
  page: number;
  totalPages: number;
  onPage: (update: (page: number) => number) => void;
}

/** Prev · "page/total" · Next controls. */
function PagerControls({ page, totalPages, onPage }: PagerControlsProps) {
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="compact" onClick={() => onPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</Button>
      <span className="text-xs text-neutral-500">{page}/{totalPages}</span>
      <Button variant="outline" size="compact" onClick={() => onPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>Next</Button>
    </div>
  );
}

/** Table-footer pager for the customer directory. Hidden on a single page. */
export default function CustomersPager({ page, limit, meta, onPage }: CustomersPagerProps) {
  if (meta.totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500">{((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total.toLocaleString()}</p>
      <PagerControls page={page} totalPages={meta.totalPages} onPage={onPage} />
    </div>
  );
}
