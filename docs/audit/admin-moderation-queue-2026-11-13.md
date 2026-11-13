# Admin moderation queue — 2026-11-13

## Scope

Expose the existing content-moderation review queue in the Faltu global admin workspace. Faltu remains limited to restaurant delivery and grocery/quick-commerce operations; this queue is a platform trust-and-safety control, not a new customer service.

## Source-backed contract

- The monolith mounts the moderation router at `/moderation`.
- `GET /moderation/queue` is protected by `requireAuth` and `requireRole('admin')`.
- The optional `status` query accepts `PENDING`, `APPROVED`, `REJECTED`, `ESCALATED`, or `ALL`.
- The service orders by `createdAt DESC` and returns at most 100 rows.
- Each row exposes `id`, `contentId`, `contentType`, `priority`, `status`, `rule`, `reasons`, `reviewedBy`, `escalatedAt`, and `createdAt`.
- `PATCH /moderation/queue/:id` accepts only an `action` of `APPROVE`, `REJECT`, or `ESCALATE`. There is no reviewer note or reason field in this route contract.

## Implementation

- Added typed `listModerationQueue(status?)` to the shared API client, plus request/response contract tests.
- Added an admin-only navigation destination and read-only queue table.
- Added status filtering, retry, loading, empty and error states.
- The screen displays only metadata returned by the API. All server text is HTML-escaped before rendering.
- No review mutation, SLA scan, classifier, rule editor or blocklist mutation is exposed in this change.

## Safety decision

Do not expose approve/reject controls while the admin cannot inspect the underlying content or an adequately scoped review context. A moderation reason string is not a substitute for the content being reviewed. The current mutation request also lacks an explicit reviewer note/reason. Keep this screen read-only until the backend offers a privacy-safe content/context resolver, immutable audit history for review decisions, and a reason-bearing review action contract.

## Follow-up gaps

1. Add a server-side, permission-checked content-context endpoint that returns only the minimum data needed to adjudicate the supported content type; redact customer PII by default.
2. Require a reviewer reason for approve/reject/escalate and persist an append-only audit record with actor, old/new status, timestamp and reason.
3. Add pagination/cursor support; the current service caps the queue at 100 records without a continuation cursor.
4. Review the moderation transition contract for stale/repeated decisions and add concurrency/idempotency tests before enabling writes.
5. Add role-matrix tests proving buyer, partner, support and other non-admin roles receive 403, while provisioned admin can read the queue.

## Verification status

- Source contract inspected in the moderation route/service and server mount.
- API-client contract tests added; not run in this execution environment.
- Admin web build, browser interaction, backend integration, and device checks not run.
