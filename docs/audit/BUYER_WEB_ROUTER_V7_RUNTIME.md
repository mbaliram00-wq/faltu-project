# Buyer Web React Router v7 Runtime Audit

Scope: `apps/buyer-web` after `react-router-dom` 6.x to 7.x migration.

## Verified
- Vite development server starts successfully.
- Homepage renders.
- `/cart` renders.
- Unknown route falls back to the homepage.
- Deep link `/orders/:orderId` renders.
- Browser refresh on a deep link does not crash.
- Mobile viewport (`390x844`) renders.
- Unit tests and production build pass.

## Not verified
- Authenticated login/logout flows.
- Protected route redirects.
- Cart persistence across reload.
- Checkout submission and payment navigation.
- Order tracking with a live backend.
- Form validation and submission.
- Back/forward navigation behavior.
- Production hosting fallback for deep links.

## Reason
Browser automation was limited and no disposable backend/test account flow was available in this audit. Backend-dependent scenarios require a running monolith and seeded buyer account.
