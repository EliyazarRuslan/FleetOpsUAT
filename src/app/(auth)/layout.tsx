export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-2 bg-surface">
      {/* Form side */}
      <div className="flex items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-md">{children}</div>
      </div>

      {/* Brand side — desktop only */}
      <div className="relative hidden lg:flex items-center justify-center overflow-hidden bg-charcoal px-10 text-white">
        <div className="absolute inset-y-0 right-0 w-96 bg-[radial-gradient(circle_at_top_right,rgba(234,179,8,0.22),transparent_60%)]" aria-hidden />
        <div className="absolute bottom-0 left-0 h-80 w-80 rounded-full bg-white/5 blur-3xl" aria-hidden />

        <div className="relative max-w-md space-y-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/20">
            <svg className="h-6 w-6 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" />
            </svg>
          </div>
          <div>
            <p className="label-eyebrow text-white/45">Goldbell Car Rental</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">
              Operations command center for the fleet ops team.
            </h2>
            <p className="mt-4 text-sm text-white/60 leading-relaxed">
              Dispatch, recovery, workshop and servicing in one place. Built to replace the
              interconnected Excel workflow used across CCE and traffic desks.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-2xl font-semibold text-white">4.5K</p>
              <p className="text-[11px] text-white/40">Vehicles</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-2xl font-semibold text-white">Live</p>
              <p className="text-[11px] text-white/40">Dispatch</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-2xl font-semibold text-white">15s</p>
              <p className="text-[11px] text-white/40">Refresh</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
