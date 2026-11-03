/** "0930 - 1000" → "0930–1000": the slot range as one compact token. */
export function slotRangeLabel(label: string): string {
  return label.replace(/\s*-\s*/g, '–');
}
