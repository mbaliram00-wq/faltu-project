/**
 * S1.3 — one-screen checkout: address, payment and review render in a single
 * scrollable card stack. No step indicator — the whole form is the screen.
 */
export interface CheckoutSection {
  id: 'address' | 'payment' | 'review';
  title: string;
  oneScreen?: true;
  expandable?: true;
  requiredFields: string[];
}

export const CHECKOUT_SECTIONS: readonly CheckoutSection[] = [
  {
    id: 'address',
    title: 'Delivery address',
    oneScreen: true,
    expandable: true,
    requiredFields: ['addressLine', 'city', 'pincode'],
  },
  {
    id: 'payment',
    title: 'Payment',
    oneScreen: true,
    expandable: true,
    requiredFields: ['paymentMethod'],
  },
  {
    id: 'review',
    title: 'Review & place order',
    oneScreen: true,
    expandable: true,
    requiredFields: ['orderSummary'],
  },
];
