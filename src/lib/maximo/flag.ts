// Maximo work-order sync UI flag (spec 2026-11-20 §4.1). Only lists the Settings section;
// the server switch is MAXIMO_SYNC_MODE in src/server/maximo/config.ts.
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

/** Client components: the inlined public flag only (no window branch → SSR and hydration agree). */
export function maximoSyncUiEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_MAXIMO_SYNC_ENABLED);
}
