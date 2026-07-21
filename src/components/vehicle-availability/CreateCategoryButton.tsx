'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

/** "Create Category" button — adds a managed category for the given scope. */
export default function CreateCategoryButton({ scope }: { scope: string }) {
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/pool-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, scope }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Create failed');
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Create failed');
      return name;
    },
    onSuccess: (name) => {
      toast.success(`Category "${name}" created`);
      queryClient.invalidateQueries({ queryKey: ['pool-categories'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <button
      type="button"
      onClick={() => {
        const name = window.prompt('New category name:')?.trim();
        if (name) create.mutate(name);
      }}
      disabled={create.isPending}
      title="Add a new category"
      className="interactive inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:border-charcoal disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
      </svg>
      Create Category
    </button>
  );
}
