# Privacy & Data Protection

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 data inventory accurate; DPDP/GDPR operational processes Planned.

> **Related:** [SECURITY.md](./SECURITY.md) · [COMPLIANCE_MATRIX.md](./COMPLIANCE_MATRIX.md) · [DATA_MODEL.md](./DATA_MODEL.md) · [OBSERVABILITY.md](./OBSERVABILITY.md)

---

## 1. Purpose

Describe what personal data Stage 1 stores, how long it is kept, how logs are redacted, and the target process for subject rights requests.

## 2. Stage 1 data inventory

| Data | Store | Sensitivity | Notes |
| --- | --- | --- | --- |
| User id (UUID) | PostgreSQL `User` | Medium | Primary key; session `sub` is stored in the Redis session record |
| Role | PostgreSQL / Redis session record | Low–Medium | |
| Phone / email | PostgreSQL `User` nullable | High | May be null in seed |
| Order history | `Order`, `OrderItem`, `OrderEvent` | Medium–High | Linked to buyerId |
| Payments | `Payment` amounts in paisa | High (financial) | No raw card data in DB |
| Inventory slots | `StockSlot` | Low | Store/product quantities |
| Request logs | Process stdout (Pino) | Medium | PII fields redacted in logger config |
| Opaque access token | Client-held; SHA-256 digest indexes Redis session record | Critical | Raw credential is not stored in PostgreSQL or used as a self-authenticating JWT |

**Not in Stage 1 runtime:** Firestore profiles, Scylla location history, marketing CDP — treat as Planned when those systems ship.

## 3. Principles

1. **Minimize** — collect only fields required for the feature.
2. **No card PAN/CVV** in Faltu systems — PSP only.
3. **Redact** secrets and auth headers in logs.
4. **Separate** demo seed data from production identities.

## 4. Retention (targets)

| Class | Target retention | Stage 1 automation |
| --- | --- | --- |
| Active orders / payments | Business + legal minimum | Manual / future jobs |
| OrderEvent audit | Long-lived (compliance) | Kept with DB backups |
| Application logs | 7–30 days (ops target) | Depends on log shipper (Planned) |
| Backups | See [BACKUP_RESTORE.md](./BACKUP_RESTORE.md) / DR | |

Exact legal retention must be confirmed with counsel for production launch.

## 5. Subject rights (process target)

| Right | Process (Planned ops) |
| --- | --- |
| Access | Support verifies identity → export user + orders |
| Correction | Update profile fields via admin tools (Planned) |
| Deletion | Anonymize user row; retain non-personal financial audit as required |
| Portability | JSON export of orders/payments |

Stage 1: no self-serve privacy API — handle via engineering/support runbooks ([SUPPORT_PLAYBOOK.md](./SUPPORT_PLAYBOOK.md)).

## 6. Logging & PII

Pino redacts authorization headers, cookies, password and token fields ([OBSERVABILITY.md](./OBSERVABILITY.md)). Do not add `console.log` of bodies containing phone/email.

## 7. Processors (planned / optional)

| Processor | Data | Notes |
| --- | --- | --- |
| Razorpay (target) | Payment tokens via SDK | PCI scope reduction |
| Firebase (target) | Auth phone | ADR-038 |
| Sentry (target) | Crash stacks | Scrub PII in config |
| SMS/Email (target) | Phone/email | [NOTIFICATIONS.md](./NOTIFICATIONS.md) |

## 8. References

- [GIG_WORKER_COMPLIANCE.md](./GIG_WORKER_COMPLIANCE.md)
- [SECURITY.md](./SECURITY.md) compliance sections
