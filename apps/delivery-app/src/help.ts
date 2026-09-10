/**
 * Help / FAQ content — rider support questions and answers.
 */

export interface FaqItem {
  question: string;
  answer: string;
}

export const RIDER_FAQ: readonly FaqItem[] = [
  {
    question: 'How do I go online?',
    answer: 'Tap the "Go Online" button on the home screen. You will start receiving dispatch offers.',
  },
  {
    question: 'How do I accept an order?',
    answer: 'When a dispatch offer appears, tap "Accept" to pick it up. The order details and navigation will appear.',
  },
  {
    question: 'What if I cannot find the pickup location?',
    answer: 'Use the navigation button to get turn-by-turn directions. If still stuck, contact support.',
  },
  {
    question: 'How do I mark an order as delivered?',
    answer: 'After handing over the order, tap "Delivered" on the Active Delivery screen.',
  },
  {
    question: 'What if the customer is not available?',
    answer: 'Wait 2 minutes, then tap "Failed Delivery". The order will be returned to the store.',
  },
  {
    question: 'How is my earnings calculated?',
    answer: 'Earnings = base delivery fee + surge multiplier + tips. Platform fee is deducted from total.',
  },
  {
    question: 'How do I take a break?',
    answer: 'Tap "Go Offline" to pause dispatch offers. You can go online again anytime.',
  },
  {
    question: 'What if I have an accident?',
    answer: 'The app detects falls and starts a 15-second countdown. Tap "I\'m OK" to cancel, or it will auto-escalate.',
  },
] as const;

export const SUPPORT_EMAIL = 'support@faltu.app';

export function faqSearch(query: string): FaqItem[] {
  const q = query.toLowerCase();
  return RIDER_FAQ.filter(
    (f) => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q),
  );
}
