# Buyer support case lifecycle — implementation note

**Date:** 2026-11-01  
**Baseline:** \`master\` at \`8394ca7d12b7d19ab0ce0170b06ba835c6804f3e\`  
**Branch:** \`feat/buyer-support-case-lifecycle-current-master-2026-11-01\`  
**Scope:** Buyer-mobile order-linked support only. No Swiggy private APIs or internals are used.

## What was missing

The buyer-mobile Help screen could create a support case but discarded the returned case ID. It did not show the buyer's case history, case conversation, or the existing combined case/order timeline. Buyers therefore had no in-app way to follow up on a support request.

The backend already exposes authenticated, buyer-owner-scoped endpoints:
- \`POST /support\` — create case and initial message.
- \`GET /support\` — list the authenticated buyer's cases.
- \`GET /support/:id\` — read one case.
- \`GET /support/:id/timeline\` — case messages merged with order events.
- \`POST /support/:id/replies\` — reply while the case is OPEN.

## Implemented in this branch

- Replaced fire-and-forget case creation with a short issue description form tied to the selected order.
- Preserve and display the server-created case ID.
- Load and display the buyer's own support case history; no buyer ID is accepted from the UI.
- Open a case to display its server-provided timeline, including buyer/support messages and order status events.
- Allow a buyer reply only while the server reports the case status as OPEN. RESOLVED/CLOSED cases are read-only in the UI; the server remains authoritative.
- Add refresh/retry affordances and loading, empty, and error states.
- Add English, Hindi and Bhojpuri copy for all new support lifecycle labels. Existing locale key-set tests cover dictionary parity.

## Deliberately not included

### Photo evidence upload

The returns backend accepts \`evidenceUrls\`, but the inspected mobile client has no buyer-authorized upload API. The existing order proof photo endpoint is rider-scoped and tied to delivery proof; the generic image upload endpoint is admin/ops-only. Reusing either would weaken authorization and ownership guarantees.

A follow-up needs a dedicated buyer-owned return-evidence endpoint that:
1. verifies the authenticated buyer owns the order and that the order is eligible for a return/evidence attachment;
2. accepts a bounded image payload and validates content type/size;
3. stores the image server-side and binds the evidence record to both buyer and order/return;
4. returns an opaque server-issued evidence ID (not an arbitrary URL);
5. enforces access control for viewing/deleting evidence and retention limits.

The mobile app also needs an approved image-picker/camera flow and permission-denied fallback. No new dependency or insecure external-URL upload was added here.

### Refund ledger timeline

The Help screen continues to show the existing server payment status and amount. A buyer-facing refund event endpoint or enriched return detail response is still needed to prove each partial refund's ledger state and provider reconciliation. The screen does not infer that a refund is complete from a return request marked RESOLVED.

## Verification status

Source contract inspection confirmed that the client method signatures match the existing API client and backend routes. The repository connector can read/write GitHub files and branches, but it cannot execute local PNPM, Vitest, Expo TypeScript, Maestro, Android builds, emulators or physical-device tests.

Required before this PR is marked ready:
\`\`\`bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile build
pnpm check:monorepo
apps/buyer-mobile/.maestro/run-all.sh
\`\`\`

Keep this PR draft until those checks pass. In particular, verify TalkBack reading order, Hindi/Bhojpuri text expansion, slow-network case creation, app background/reopen, closed-case reply rejection, and buyer-A / buyer-B case isolation.
