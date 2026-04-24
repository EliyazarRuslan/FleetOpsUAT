export default function Loading() {
  return (
    <div className="space-y-5 page-container-fluid">
      <div className="space-y-2" aria-hidden>
        <div className="h-3 w-24 animate-pulse rounded bg-[#E8E0D8]" />
        <div className="h-6 w-64 animate-pulse rounded bg-[#E8E0D8]" />
        <div className="h-3 w-80 animate-pulse rounded bg-[#E8E0D8]" />
      </div>
      <div className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-32" />
      <div className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-32" />
      <div className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-32" />
      <div className="animate-pulse rounded-2xl bg-white border border-[#E8E0D8] h-32" />
      <span className="sr-only">Loading repair completed</span>
    </div>
  );
}
