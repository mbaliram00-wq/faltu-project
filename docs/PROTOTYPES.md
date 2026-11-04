# Prototype and experimental-work policy

**Last Updated:** 2026-11-04  
**Status: Implemented** (policy)

## Runtime truth

There is no active `ENABLE_PROTOTYPES` runtime gate in the monolith. Do not add this environment flag or assume that a package is inactive because an old document calls it a prototype.

Some earlier experimental packages were removed in 2026-09. That historical removal does not describe the current package inventory: the current monolith imports and mounts active capabilities including supplier receiving, ads, dark-store operations, map matching, returns, compliance, payouts, moderation, support and webhooks.

Use [modules/README.md](modules/README.md) for the current package inventory and [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for the implementation-status view. For exact route behavior, inspect `apps/backend/monolith/src/server.ts` and the module route handlers.

## Policy for new work

- Do not add speculative domain packages or duplicate an existing capability.
- Keep experiments out of production routes and persistent customer data until a real product requirement, owner, rollback plan and tests exist.
- Do not hide required checkout, payment, inventory, dispatch, support or compliance paths behind prototype flags.
- A temporary feature flag belongs in the existing config module and must have an owner, default, rollout plan and removal condition.
- When a capability is retired, trace consumers, routes, migrations, scheduled jobs, event topics and app-store/release dependencies before deletion; update the active inventory in the same change.
