# Faltu Admin UI/UX Audit — 2026-11-10

## Scope and evidence

Reviewed `apps/admin-web`, `apps/admin-mobile`, the shared `docs/UI_UX_SYSTEM.md`, `packages/utils/src/login-otp.ts`, and the API client contract. This audit covers the global administrator control plane for grocery/quick-commerce and restaurant delivery operations. It does not treat partner, picker/packer, rider, or support work as admin responsibilities.

## Findings addressed in this branch

| Priority | Finding | Change |
|---|---|---|
| P1 | Browser session expiry could leave the operator with a stale privileged shell. | Added an API-client unauthorized handler that clears the web admin's operator-visible snapshot and asks for sign-in again. The browser remains cookie/CSRF authenticated; the short-lived token is used for the WebSocket handshake. |
| P1 | Sign-out left order, payment, dispatch and inventory data in the mobile admin process. | Disconnect now clears all privileged data, errors, loading/confirmation state and queued WebSocket refresh work. |
| P1 | A dashboard incident could point to an order outside the first 100 rows; Orders silently fell back to the queue. | Resolve incident-linked order IDs directly, show loading, and provide a retryable not-found state. |
| P1 | Dispatch, auto-assignment and restock actions could execute without a second operator confirmation. | Added explicit impact confirmations and tests for their descriptors. |
| P1 | Promo enable and kill-switch restoration were one-tap platform-wide writes. | Added explicit confirmation prompts and tests. |
| P1 | Privileged writes could be confirmed against an offline or stale web snapshot. | Confirmation now requires online state and a successful snapshot newer than the configured freshness threshold. |
| P2 | Web refresh failure/loading was not visible as a clear operator state. | Added inline loading, error and retry states. |
| P2 | The web admin had no practical way to jump between its long operational sections. | Added sticky section navigation and anchors for overview, orders, dispatch, configuration, payments, returns and system controls. |
| P2 | The web admin shell had minimal responsive and keyboard-focus styling. | Added small-screen table overflow, spacing, focus-visible, larger mobile controls and reduced-motion handling. |

## Important design decisions

- `getToken: () => null` in the admin web API client is intentional. The web session is established through an HttpOnly cookie; cookie-authenticated mutations use CSRF protection. The returned access token is used by the WebSocket connection, not stored as a browser bearer token.
- The native admin uses its existing short-lived token storage and shared API client. This branch clears operator-visible state on disconnect; it does not change the underlying authentication contract.
- The admin remains global scope. Store-level inventory is still presented as a facility-scoped operation with explicit facility identity in the UI.

## Verification status

- GitHub source inspection: verified current `master` base and the seven intended source/test files.
- Static source-contract checks: verified the new confirmation gates, freshness check, navigation anchors, responsive CSS, incident order lookup and sign-out purging are present.
- Unit tests, TypeScript builds, lint, Android/iOS runtime, keyboard/screen-reader checks and browser visual regression have **not** been executed in this environment. Draft PR CI must run before merge.
- The latest observed `master` CI run before this branch was created (run 42732015403, 2026-11-10) had failures in `docker`, `integration` and `gate (24)`. The run had no downloadable job log artifact through the connector. Do not attribute those failures to these changes.

## Remaining P1/P2 work

1. Split the 1,500-line admin web renderer into feature sections with per-surface loading/error/empty states. The current patch adds navigation but intentionally avoids a high-risk rewrite.
2. Replace hardcoded Karnataka welfare compliance controls and prescription review flows with a Bihar/India-relevant policy decision. Do not silently change region codes or delete endpoints until backend product scope and legal requirements are confirmed.
3. Add request-identity guards for concurrent order detail and inventory lookups, so a late response cannot overwrite a newer operator selection.
4. Add web DOM-level tests for session expiry, stale-write blocking, confirmations and navigation. Existing boot coverage is intentionally shallow.
5. Verify evidence attachment URLs allow only HTTPS and expected storage hosts before using them as image/link sources.
6. Run mobile emulator checks on low-end Android, including offline reconnect, OTP expiry, accessibility scaling, rotation/tablet layout and confirmation dismissal.
