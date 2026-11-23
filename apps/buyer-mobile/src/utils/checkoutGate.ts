/**
 * checkoutBlocked — the single rule for whether "Pay" may place an order.
 *
 * A buyer-confirmed destination is part of the gate: the server's `require_pin`
 * flag is off by default, so checkout without coordinates can fall back to the
 * city anchor and create an order with no delivery location. A saved address
 * or the current GPS fix must be explicitly selected and serviceability checked.
 */
export interface CheckoutGate {
  /** A checkout request actively mutating the order (not a prior payment awaiting settlement). */
  placing: boolean;
  /** Cart lines — empty cart has nothing to pay for. */
  lineCount: number;
  /** Paisa still needed to reach the store minimum (0 = satisfied). */
  needMorePaisa: number;
  /** false = pin is out of the delivery range; null = not checked yet. */
  serviceable: boolean | null;
  /** Address book fetch finished (success or error). */
  pinsLoaded: boolean;
  /** One explicitly selected saved or current delivery destination resolves. */
  hasPin: boolean;
}

/** Shown when the buyer has not selected a delivery destination. */
export const NO_PIN_MESSAGE = 'Choose a delivery location to place your order';

/**
 * Shown when a pin exists but has no coordinates — the range check can never
 * run, so checkoutBlocked fails closed with serviceable === null.
 */
export const NO_GPS_MESSAGE = 'Set a location for this address to continue';

/** Closed-but-in-range vs actually outside the radius. */
export function serviceabilityLabel(
  serviceable: boolean,
  nearest?: { distanceKm: number; radiusKm: number; openNow: boolean } | null,
): string | null {
  if (serviceable) return null;
  if (nearest && nearest.distanceKm <= nearest.radiusKm && !nearest.openNow) return 'Store closed';
  return 'Out of range';
}

export function checkoutBlocked(gate: CheckoutGate): boolean {
  if (gate.placing) return true;
  if (gate.lineCount === 0) return true;
  if (gate.needMorePaisa > 0) return true;
  // Never let Pay race ahead of the address book fetch.
  if (!gate.pinsLoaded) return true;
  if (!gate.hasPin) return true;
  // Fail closed: null means the range check never finished (throw / no coords).
  return gate.serviceable !== true;
}

/**
 * A previous prepaid payment awaiting settlement is not an in-flight request
 * lock. The local payStarting guard remains responsible for new double taps.
 */
export function isCheckoutSubmissionBusy(phase: string): boolean {
  return phase === 'CHECKING_OUT';
}

/**
 * Persisted orders may be replayed only for their exact original quote.
 * Missing legacy quote metadata must not hijack a different new checkout.
 */
export function matchesPendingCheckoutQuote(persistedQuoteId: string | null, requestedQuoteId: string): boolean {
  return typeof persistedQuoteId === 'string' &&
    persistedQuoteId.length > 0 &&
    persistedQuoteId === requestedQuoteId;
}
