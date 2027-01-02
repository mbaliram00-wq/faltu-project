/**
 * PriceText — formats integer paisa as Indian Rupee with ₹1,00,000 grouping.
 * Avoids floating-point division so large paisa values stay exact.
 */
export function formatPaisa(paisa: number): string {
  if (!Number.isFinite(paisa)) return '₹0';
  // Money is integer paisa by contract; truncate (never round up) a stray fraction.
  const rounded = Math.trunc(paisa);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  const digits = String(rupees);
  let grouped = digits;
  if (digits.length > 3) {
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3);
    grouped = `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
  }
  const fraction = paise === 0 ? '' : `.${String(paise).padStart(2, '0')}`;
  return `${sign}₹${grouped}${fraction}`;
}
