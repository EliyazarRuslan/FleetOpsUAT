'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';

interface ColumnDef {
  key: string;
  label: string;
  maxWidth?: string;
  format?: (val: unknown) => string;
  badge?: (val: unknown) => { text: string; cls: string } | null;
}

interface GenericFleetTabProps {
  apiUrl: string;
  queryKey: string;
  columns: ColumnDef[];
  emptyTitle?: string;
  emptyDescription?: string;
}

export default function GenericFleetTab({ apiUrl, queryKey, columns, emptyTitle, emptyDescription }: GenericFleetTabProps) {
  const { data, isLoading, isError } = useQuery({
    queryKey: [queryKey],
    queryFn: async () => {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const items: Record<string, unknown>[] = data?.data ?? [];

  if (isLoading) return <div className="flex items-center justify-center py-16"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>;
  if (isError) return <div className="p-4"><EmptyState tone="error" title="Failed to load" /></div>;
  if (items.length === 0) return <div className="p-4"><EmptyState title={emptyTitle ?? 'No data'} description={emptyDescription} /></div>;

  return (
    <>
      {/* Desktop */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              {columns.map((col) => (
                <th key={col.key} className="px-3 py-2 text-left label-th">{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {items.map((item, i) => (
              <tr key={i} className="hover:bg-neutral-50/50">
                {columns.map((col, j) => {
                  const raw = item[col.key];
                  const badge = col.badge?.(raw);
                  const text = col.format ? col.format(raw) : String(raw ?? '—');
                  return (
                    <td key={j} className={`px-3 py-2 ${j === 0 ? 'font-bold text-charcoal' : 'text-neutral-600'} ${col.maxWidth ? `max-w-[${col.maxWidth}] truncate` : ''}`}>
                      {badge ? <span className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>{badge.text}</span> : text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="md:hidden divide-y divide-neutral-100">
        {items.map((item, i) => (
          <div key={i} className="px-4 py-3 space-y-1">
            <p className="font-bold text-charcoal text-sm">{String(item[columns[0]?.key] ?? '')}</p>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-neutral-500">
              {columns.slice(1, 5).map((col) => {
                const val = item[col.key];
                if (!val) return null;
                return <span key={col.key}>{col.label}: {col.format ? col.format(val) : String(val)}</span>;
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-neutral-100 px-4 py-2 text-xs text-neutral-400">{items.length} records</div>
    </>
  );
}
