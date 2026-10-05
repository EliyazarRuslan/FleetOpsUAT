import { TENANT, brandLine } from '@/lib/tenant';
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-2 bg-surface">
      {/* Form side */}
      <div className="flex items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-md">{children}</div>
      </div>

      {/* Brand side — desktop only */}
      <div className="relative hidden lg:flex items-center justify-center overflow-hidden bg-[#1A1A1A] px-10 text-white">
        <div className="absolute inset-y-0 right-0 w-[32rem] bg-[radial-gradient(circle_at_top_right,rgba(248,179,36,0.25),transparent_55%)]" aria-hidden />
        <div className="absolute -bottom-24 -left-24 size-96 rounded-full bg-[var(--color-primary)]/5 blur-3xl" aria-hidden />
        <div className="absolute inset-x-0 top-0 h-[3px] bg-[var(--color-primary)]" aria-hidden />
        <div className="font-mono absolute bottom-10 left-10 text-xs uppercase tracking-eyebrow text-white/30">
          Fleet · CMD · 001
        </div>

        <div className="relative max-w-md space-y-8">
          <div className="flex items-center gap-3">
            <span className="font-display flex size-10 items-center justify-center rounded-sm bg-[var(--color-primary)] text-lg font-black leading-none text-black">
              GB
            </span>
            <div>
              <p className="text-xs uppercase tracking-eyebrow text-[var(--color-primary)]">{brandLine(TENANT.tagline)}</p>
              <p className="text-sm font-semibold tracking-tight text-white/90">Car Rental · Singapore</p>
            </div>
          </div>
          <div>
            <h2 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight">
              Operations<br />
              <span className="text-[var(--color-primary)]">command center</span><br />
              for the fleet.
            </h2>
            <div className="mt-6 h-[2px] w-16 bg-[var(--color-primary)]" />
            <p className="mt-6 text-sm leading-relaxed text-white/60">
              Dispatch, recovery, workshop and servicing in one place.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
