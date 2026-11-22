# Defect Register

**Status:** Partial

| ID | Severity | App/Platform | Screen/Workflow | Reproduction | Expected | Actual | Root cause | Files | Fix | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| UAT-ENV-001 | P2 | Mobile/Android | Device UAT | Moto G85 remained on keyguard; Maestro could not interact | Device unlocked for UAT | Device locked | Environment/device state, not product code | N/A | None | BLOCKED |
| UAT-ENV-002 | P3 | Test infra | Lint | `pnpm lint` OOMs on whole repo including `.worktrees` | Lint completes | Heap OOM | `.worktrees` included in lint scope | eslint config | Run with `--ignore-pattern '.worktrees/**'` | WORKAROUND |
| WEB-001 | P3 | Buyer web | Search autocomplete | Open home page; browser console accessibility issue | Input has id/name | Missing id/name | Missing attributes | `apps/buyer-web/src/components/ui/SearchAutocomplete.tsx` | Added `id` and `name` | FIXED |
| E2E-001 | P3 | Backend API | Demo e2e cart path | `pnpm demo:e2e` | Full happy path | Stops at `add_items_after_checkout` disabled | Intentional feature flag default false | `packages/modules/config/src/defaults.ts` | None (by design) | ACCEPTED |
| REL-001 | P2 | Backend | Webhook/refund workers | Heavy local load | Transactions start promptly | `Unable to start a transaction in the given time` | Not root-caused; possible pool pressure | `packages/modules/webhooks/src/service.ts`, `apps/backend/monolith/src/refund-order-outbox-worker.ts` | None yet | OPEN |