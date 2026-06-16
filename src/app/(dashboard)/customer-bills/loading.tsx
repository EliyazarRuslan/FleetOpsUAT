export default function Loading() {
  return (
    <div className="space-y-5 page-container-fluid">
      <div className="space-y-2" aria-hidden>
        <div className="h-3 w-24 animate-pulse rounded bg-[#E8E0D8]" />
        <div className="h-6 w-64 animate-pulse rounded bg-[#E8E0D8]" />
        <div className="h-3 w-96 max-w-full animate-pulse rounded bg-[#E8E0D8]" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4" aria-hidden>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-24" />
        ))}
      </div>
      <div className="flex flex-wrap gap-2" aria-hidden>
        <div className="h-9 w-44 animate-pulse rounded-lg bg-[#E8E0D8]" />
        <div className="h-9 w-44 animate-pulse rounded-lg bg-[#E8E0D8]" />
        <div className="h-9 w-40 animate-pulse rounded-lg bg-[#E8E0D8]" />
        <div className="h-9 w-40 animate-pulse rounded-lg bg-[#E8E0D8]" />
      </div>
      <div className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-96" />
      <span className="sr-only">Loading customer bills</span>
    </div>
  );
}
