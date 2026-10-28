# Browser Authentication Test Report

**Date:** 2026-10-28
**Status:** NOT RUN — No browser test tooling available

## Available tooling

- No Playwright, Cypress, or Puppeteer in dependencies.
- Chrome DevTools MCP available but requires a running browser + app.
- Vite dev servers can be started for manual testing.

## What was verified

- Unit tests: cookie set/clear, CSRF guard logic (8 tests in `cookies.test.ts`).
- Integration tests: auth, OTP, refresh, logout via HTTP (89 tests).
- TypeScript: all web apps compile.
- Production builds: buyer-web, admin-web, support-web, dark-store-web, rider-web all build successfully.

## What was NOT verified

- Real browser cookie creation and `HttpOnly`/`Secure`/`SameSite` attributes.
- CSRF token rejection in a real browser (missing/incorrect/invalidated).
- Cross-origin credentialed request rejection.
- Legacy `localStorage` token cleanup on page load.
- Session restoration after reload.
- Expired session handling and reauthentication.
- WebSocket subprotocol handshake in a real browser.
- Safe redirect after login.

## Recommendation

Add Playwright to the monorepo for browser auth E2E tests. Minimum scenarios:
1. Login → cookie set → reload → still authenticated.
2. Logout → cookie cleared → reload → unauthenticated.
3. POST without CSRF token → 403.
4. POST with wrong CSRF token → 403.
5. POST with correct CSRF token → 200.
6. Expired session → 401 → redirect to login.
7. Legacy `localStorage` tokens cleared on boot.