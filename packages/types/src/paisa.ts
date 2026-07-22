export type Paisa = number;

export function fromRupees(amount: number): Paisa {
  return Math.round(amount * 100);
}

export function toRupees(paisa: Paisa): number {
  return paisa / 100;
}

export function format(paisa: Paisa): string {
  return `₹${(paisa / 100).toFixed(2)}`;
}
