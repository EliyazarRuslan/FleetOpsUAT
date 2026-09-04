/** Thrown by the roster data layer when caller-supplied data is invalid
 *  (overlapping rates, bad month key…). Routes map it to HTTP 400. */
export class RosterInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RosterInputError';
  }
}
