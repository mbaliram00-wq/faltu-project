# Prototype packages (policy)

**Last Updated:** 2026-10-04
**Status: Implemented** (policy)

## Runtime

There is no `ENABLE_PROTOTYPES` flag and no gated prototype mount in the monolith. It was removed
2026-09 (schema + docs) once the prototype packages it gated were deleted for zero consumers:
`supplier`, `kitchen`, `pharmacy`, `subscriptions`, `gourmet`, `shopping-assistant`, `pickpath`,
`dr`, `experiments`, `passkey`, `scim`, `bnpl`, `policy`, `private-labels`, `retail-media`,
`trusted-otp`, `session-manager`, plus earlier `ads`,
`private-label`, `partners`, `search-rrf`, `mcp-gateway`, `feature-flags`.

Remaining in-process seams (`@faltu/ai-gateway` LLM providers, `@faltu/analytics` event batch
validator, `@faltu/modules/risk-engine` order-fraud rules) are consumed directly by the monolith —
not route mounts.

Health no longer reports `checks.prototypes`.

## Policy for new work

Do not add prototype modules. Build the spine need directly (Prisma model + migration, mounted with
tests + `demo:e2e` path, OpenAPI + API_CONTRACT_MATRIX entry, documented as ✅ in
IMPLEMENTATION_STATUS).
