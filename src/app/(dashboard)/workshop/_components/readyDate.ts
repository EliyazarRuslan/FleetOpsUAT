// ISO date helpers for the "Est. ready" field — store at noon UTC so the
// calendar day is stable across the SG timezone in both the date-input
// prefill and the display formatter.
export const toDateInput = (v: string | null): string => (v ? new Date(v).toISOString().slice(0, 10) : '');
export const toReadyIso = (d: string): string | null => (d ? new Date(`${d}T12:00:00Z`).toISOString() : null);
