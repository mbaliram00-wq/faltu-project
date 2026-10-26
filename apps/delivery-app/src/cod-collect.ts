/**
 * COD amount entry — integer paisa only (₹1 = 100 paisa). The rider often gets
 * less cash than the bill, and the backend allows partial collections
 * (`POST /orders/{id}/cod/collect` → PAID only when the full amount is in).
 * Never let the client decide what is settled: this only validates input.
 */
export const COD_MIN_PAISA = 1;

/** "123", "123.5", "₹123.50" → paisa. Returns null when unparseable. */
export function parseRupeesToPaisa(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupees, paise = ''] = cleaned.split('.');
  const value = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  return Number.isSafeInteger(value) ? value : null;
}

/** Null when the amount may be sent; otherwise rider-facing copy. */
export function codCollectError(amountPaisa: number | null, outstandingPaisa: number): string | null {
  if (amountPaisa == null) return 'Enter an amount like 250 or 249.50';
  if (amountPaisa < COD_MIN_PAISA) return 'Amount must be at least ₹0.01';
  if (amountPaisa > outstandingPaisa) {
    return `Only ${formatPaisa(outstandingPaisa)} is outstanding`;
  }
  return null;
}

/**
 * A collection whose answer never arrived (timeout, dropped connection) may or
 * may not have landed — the server ADDS the amount, so a blind retry records
 * the cash twice. Compare the server's collected total before and after:
 * LANDED ⇒ it went through, RETRY_SAFE ⇒ nothing was recorded, UNKNOWN ⇒ the
 * re-read failed, so keep the error and let the rider decide.
 */
export type CodRetryOutcome = 'LANDED' | 'RETRY_SAFE' | 'UNKNOWN';

export function codRetryOutcome(
  collectedBefore: number,
  collectedAfter: number | null,
): CodRetryOutcome {
  if (collectedAfter == null) return 'UNKNOWN';
  return collectedAfter > collectedBefore ? 'LANDED' : 'RETRY_SAFE';
}

function formatPaisa(paisa: number): string {
  const abs = Math.abs(Math.round(paisa));
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  return paise === 0 ? `₹${rupees}` : `₹${rupees}.${String(paise).padStart(2, '0')}`;
}

/**
 * Idempotency key for one COD attempt. A retry of the SAME amount reuses the
 * key, so the server can recognise the replay instead of adding the cash
 * twice. A different amount needs a new key — the server rejects a reused key
 * that names a different amount (`IDEMPOTENCY_CONFLICT`).
 *
 * Charset matches the server contract: [A-Za-z0-9._:-]{8,128}.
 */
export function newCodIdempotencyKey(now = Date.now(), rand = Math.random()): string {
  const suffix = Math.floor(rand * 36 ** 8).toString(36).padStart(8, '0');
  return `cod_${now.toString(36)}_${suffix}`;
}
