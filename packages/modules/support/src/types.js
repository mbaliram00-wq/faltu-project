/** Support case lifecycle. CLOSED is terminal; RESOLVED can be reopened to OPEN. */
export const SUPPORT_CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'];
/** Routing intents — mirrors moderation TicketIntent (no sibling imports). */
export const SUPPORT_INTENTS = [
    'refund',
    'order_status',
    'delivery',
    'payment',
    'account',
    'product',
    'other',
];
export const SUPPORT_AUTHOR_ROLES = ['buyer', 'rider', 'support', 'admin'];
//# sourceMappingURL=types.js.map