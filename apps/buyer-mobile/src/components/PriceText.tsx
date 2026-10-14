/**
 * PriceText — formats paisa as Indian Rupee with ₹1,00,000 grouping.
 * ponytail: toLocaleString('en-IN') handles Indian numbering natively.
 */
export function formatPaisa(paisa: number): string {
  if (!Number.isFinite(paisa)) return '₹0';
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  const rupees = abs / 100;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₹${formatted}`;
}
