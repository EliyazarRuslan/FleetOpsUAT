export type NricInput = { last4: string } | { noNric: true; idNote: string };

export function maskNric(input: NricInput): string {
  if ('last4' in input) return /^[0-9]{3}[A-Z]$/.test(input.last4) ? `XXXXX${input.last4}` : 'N/A';
  const note = input.idNote.trim().toUpperCase();
  return /^(?=.*[0-9])[A-Z0-9]{1,12}$/.test(note) ? `Passport XXXX${note.slice(-4)}` : 'N/A';
}

const singaporeTime = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function formatSigningTime(date: Date): string {
  const parts = Object.fromEntries(singaporeTime.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.day} ${parts.month} ${parts.year} ${parts.hour}:${parts.minute}`;
}
