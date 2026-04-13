'use client';

export default function PlaceholderPage() {
  const name = window.location.pathname.split('/').pop()?.replace(/-/g, ' ') ?? '';
  return (
    <div className="flex flex-col items-center justify-center py-32 animate-fade-in">
      <div className="rounded-2xl border border-neutral-100 bg-white p-10 text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Coming Soon</p>
        <h1 className="mt-2 text-2xl font-semibold capitalize text-charcoal">{name}</h1>
        <p className="mt-3 max-w-sm text-sm text-neutral-500">
          This module is being built. The API and data infrastructure are ready.
        </p>
      </div>
    </div>
  );
}
