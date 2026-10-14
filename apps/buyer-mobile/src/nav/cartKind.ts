/** ponytail: one server cart. "both" stays for a dual-cart later — never inferred here. */
export type CartKind = 'empty' | 'food' | 'grocery' | 'both';

export function inferCartKind(itemCount: number, cuisine?: string | null): CartKind {
  if (itemCount <= 0) return 'empty';
  return cuisine ? 'food' : 'grocery';
}
