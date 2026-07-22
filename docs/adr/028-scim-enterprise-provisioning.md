# ADR-028: SCIM 2.0 Enterprise Provisioning

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-026](026-authorization-rbac-abac-rebac.md), [SECURITY.md](../SECURITY.md) **Author:** Identity Team

## Context

WerOne's B2B Supply Chain and Quick Commerce services target enterprise customers. Enterprise procurement now requires
SCIM 2.0 provisioning (SOC 2 CC6.3, Okta/Entra ID/Google Workspace integration). Without SCIM, enterprise customers must
manually provision users — a procurement blocker. SCIM is also required for automated deprovisioning (offboarding
compliance).

## Decision

Adopt SCIM 2.0 (RFC 7643 / RFC 7644) for automated user provisioning:

- **Endpoints mounted at** `/scim/v2/`: `Users` (CRUD + PATCH `active:false` deactivation), `Groups` (CRUD + member
  management)
- **Authentication:** Per-tenant bearer token, rotated every 90 days
- **Rate limited:** 100 req/min per tenant
- **SCIM → Identity Platform flow:**
  1. IdP (Okta/Entra ID) pushes user via SCIM
  2. User created in Firebase Auth + PostgreSQL profile
  3. Role assigned per organization/tenant
  4. Webhook fires to B2B / QCom services for downstream provisioning
  5. On deprovision (`active: false`): revoke all sessions, revoke all refresh tokens, mark user inactive
- **Just-in-time (JIT) provisioning:** First SAML/OIDC login auto-creates user profile if SCIM push not yet synced
- **Implementation:** Dedicated SCIM Gateway within Identity API, backed by PostgreSQL (user + group mapping) + Redis
  (provisioning queue)

## Consequences

- **Gain:** Enterprise procurement requirement met. SOC 2 CC6.3 evidence available.
- **Gain:** Automated offboarding — deprovisioning triggers session + token revocation across all services.
- **Lose:** Additional infrastructure (SCIM Gateway service). SCIM XML/JSON payload parsing complexity.
- **Lose:** IdP-side configuration required per tenant (non-trivial onboarding step).

### Enterprise SSO (SAML 2.0 / OIDC)

Ships alongside SCIM in Phase 2:

| Feature | Mechanism | Library |
|---|---|---|
| IdP-initiated SSO | SAML 2.0 HTTP-POST binding | `samlify` (Node.js) or equivalent |
| SP-initiated SSO | OIDC authorization code flow | `openid-client` |
| IdP discovery | Email domain → IdP lookup (`SELECT idp_config FROM orgs WHERE domain = ?`) | User Service |
| JIT provisioning | First SAML login auto-creates user profile via SCIM gateway | SCIM gateway |
| Per-tenant IdP config | Org-level SAML metadata upload + attribute mapping | Admin Console |

**Flow:**
1. User enters email → User Service resolves domain `@acme.com` → finds SAML/OIDC IdP config
2. User redirected to IdP login page
3. IdP authenticates → SAML assertion / OIDC token returned
4. Assertion validated (signature + audience + expiry)
5. JIT provisioning: if user doesn't exist → SCIM gateway creates profile with role mapping
6. Session created in Session Manager (:3028)
7. User redirected to app

**Per-tenant configuration** (admin-app):
- Upload SAML metadata XML
- Map IdP attributes to WerOne roles (e.g., `saml_Attribute_AppRole` → `manager`)
- Test connection button
- Enable/disable toggle

Track as: `org_sso_config` table (PostgreSQL), cached in Redis.
