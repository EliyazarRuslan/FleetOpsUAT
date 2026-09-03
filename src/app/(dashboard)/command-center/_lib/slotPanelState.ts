/** Which body a slot panel shows: a fallback state, or the real job table. */
export type SlotPanelState = 'loading' | 'error' | 'empty' | 'table';

export interface SlotPanelStateInput {
  hasDetail: boolean;
  isLoading: boolean;
  isError: boolean;
  jobCount: number;
  ghostCount: number;
  /** The inline New Job row is open in this panel — never show "empty" then. */
  adding: boolean;
}

/** First-load skeleton → first-load error → empty lane → table. */
export function slotPanelState(input: SlotPanelStateInput): SlotPanelState {
  if (!input.hasDetail && input.isLoading) return 'loading';
  if (!input.hasDetail && input.isError) return 'error';
  if (input.jobCount === 0 && input.ghostCount === 0 && !input.adding) return 'empty';
  return 'table';
}
