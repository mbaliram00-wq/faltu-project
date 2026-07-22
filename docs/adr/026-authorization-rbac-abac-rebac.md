# ADR-026: Three-Layer Authorization (RBAC + ABAC + ReBAC)

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-023](023-passkey-first-authentication.md), [ADR-027](027-session-manager.md),
[ADR-038](038-firebase-auth-identity.md) **Author:** Identity Team

## Context

WerOne currently uses RBAC with 9 roles enforced at the API Gateway and service layer. This breaks down for multi-store
management (manager of stores A,B but not C), partner-delegated access (accountant with limited finance access), and B2B
tenant isolation (B2B Supply Chain and Quick Commerce have org-specific roles). Pure RBAC cannot express per-resource
permissions. Pure ABAC becomes unwieldy at scale.

## Decision

Adopt a three-layer authorization model:

### Layer 1: RBAC (Role-Based Access Control)

- Coarse roles: `buyer`, `rider`, `picker`, `packer`, `kitchen`, `partner`, `support_agent`, `manager`, `admin`
- Permissions encoded as JWT custom claims (fast, no lookup for simple checks)
- Used for: route-level guards, UI component visibility, menu-level permissions

### Layer 2: ABAC (Attribute-Based Access Control)

- Policy engine (Open Policy Agent / Cedar) evaluates context attributes:
  - `user.department`, `user.storeIds[]`, `user.orgId`
  - `resource.storeId`, `resource.ownerId`, `resource.type`
  - `environment.time_of_day`, `environment.geo_zone`, `environment.device_trust`
- Used for: sensitive operations (menu edits after hours, cross-store data access, admin actions from untrusted devices)

### Layer 3: ReBAC (Relationship-Based Access Control)

- Graph-based permissions via OpenFGA (Zanzibar-style):
  - Stores `{user, relation, object}` tuples: `{"user:alice", "manager", "store:b"}`
  - Checks: `Check(user:alice, manage, store:b)` → `{allowed: true}`
- Used for: shared resource access, partner-delegated permissions, org hierarchies
- Consistency: 1s cache TTL (caveated consistency — acceptable for most checks)

All three layers checked in parallel. DENY wins if any layer rejects.

## Consequences

- **Gain:** Expresses permissions RBAC cannot (per-store, per-resource, delegated).
- **Gain:** ReBAC naturally models partner delegation and multi-org hierarchies.
- **Lose:** ABAC + ReBAC add ~5-15ms per auth check. Mitigated by caching (Redis, 1s TTL).
- **Lose:** OpenFGA is an additional infrastructure dependency (PostgreSQL + API server).
- **Lose:** Policy authoring requires tooling — cannot rely on code-only permission definitions.
