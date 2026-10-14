/**
 * COD amount entry — integer paisa only (₹1 = 100 paisa). The rider often gets
 * less cash than the bill, and the backend allows partial collections
 * (`POST /orders/{id}/cod/collect` → PAID only when the full amount is in).
 * Never let the client decide what is settled: this only validates input.
 */
export const COD_MIN_PAISA = 1;
/** "123", "123.5", "₹123.50" → paisa. Returns null when unparseable. */
export function parseRupeesToPaisa(input) {
    const cleaned = input.replace(/[₹,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned))
        return null;
    const [rupees, paise = ''] = cleaned.split('.');
    const value = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
    return Number.isSafeInteger(value) ? value : null;
}
/** Null when the amount may be sent; otherwise rider-facing copy. */
export function codCollectError(amountPaisa, outstandingPaisa) {
    if (amountPaisa == null)
        return 'Enter an amount like 250 or 249.50';
    if (amountPaisa < COD_MIN_PAISA)
        return 'Amount must be at least ₹0.01';
    if (amountPaisa > outstandingPaisa) {
        return `Only ${formatPaisa(outstandingPaisa)} is outstanding`;
    }
    return null;
}
function formatPaisa(paisa) {
    const abs = Math.abs(Math.round(paisa));
    const rupees = Math.floor(abs / 100);
    const paise = abs % 100;
    return paise === 0 ? `₹${rupees}` : `₹${rupees}.${String(paise).padStart(2, '0')}`;
}
//# sourceMappingURL=cod-collect.js.map