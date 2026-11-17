# Compliance Requirements Matrix

**Last Updated:** 2026-07-25
**Status: Partial** — tracking matrix; many controls Planned until multi-app production launch.

> **Related:** [SECURITY.md](./SECURITY.md) · [PRIVACY.md](./PRIVACY.md) · [GIG_WORKER_COMPLIANCE.md](./GIG_WORKER_COMPLIANCE.md) · [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md)

---

## 1. Frameworks in scope (by stage)

| Framework | Stage 1 | Later stages | Notes |
| --- | --- | --- | --- |
| Baseline security hygiene | Yes | Yes | Helmet, opaque Redis sessions, rate limit, secrets in env |
| DPDP (India) | Partial | Full | Data inventory started in PRIVACY.md |
| PCI-DSS | SAQ-oriented | Confirm SAQ type | No PAN storage; PSP handles cards |
| FSSAI / food safety ops | N/A code | Partner ops | Product/partner compliance |
| Gig worker regs | Live (Karnataka) | Yes | Welfare fee accrual + quarterly filing; see GIG_WORKER_COMPLIANCE.md |
| GDPR-like (if EU users) | Planned | If applicable | Data subject rights process |

## 2. Control matrix

| ID | Requirement | Control today | Owner | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| C1 | Encrypt data in transit | TLS at edge (prod target); local HTTP | Platform | Partial | DEPLOYMENT_TOPOLOGY, SECURITY |
| C2 | Encrypt data at rest | Cloud disk encryption (env-dependent) | Platform | Partial | Infra runbooks |
| C3 | AuthN on sensitive APIs | Opaque bearer session + requireAuth | Backend | Implemented | AUTHENTICATION.md, API.md |
| C4 | AuthZ least privilege | Owner-or-admin | Backend | Partial | AUTHORIZATION.md |
| C5 | No card data storage | Paisa amounts only; no PAN fields | Payments | Implemented | schema.prisma, PAYMENT_ARCHITECTURE |
| C6 | Payment idempotency | gatewayTxId / ProcessedWebhook | Payments | Implemented | ADR-011 |
| C7 | Audit order changes | OrderEvent append-only | Backend | Implemented | ORDER_STATE_MACHINE |
| C8 | Rate limiting | Global limiter + Redis | Backend | Implemented | RATE_LIMITING.md |
| C9 | Secret management | Env vars; no commit | Security | Partial | SECRETS_MANAGEMENT, ENV |
| C10 | Vulnerability mgmt | CI lint/test; audit cadence Planned | Security | Partial | DEPENDENCY_MANAGEMENT |
| C11 | Logging without secret leak | Pino redact | Backend | Implemented | OBSERVABILITY |
| C12 | Backup & restore | Documented procedures | SRE | Partial | BACKUP_RESTORE, DR |
| C13 | Incident response | Severity + on-call docs | SRE | Partial | INCIDENT_MANAGEMENT, ON_CALL |
| C14 | Privacy rights | Manual process | Support/Legal | Planned | PRIVACY.md |
| C15 | Gig worker compliance | Design doc | Product/Legal | Planned | GIG_WORKER_COMPLIANCE |
| C16 | Content moderation | Design doc | Trust & Safety | Planned | CONTENT_MODERATION |
| C17 | Fraud controls | Design doc | Risk | Planned | FRAUD_DETECTION |

## 3. PCI scope statement (Stage 1)

Faltu Stage 1 **does not** store, process, or transmit raw cardholder data in the monolith. Payment rows store amounts (paisa), provider string, and gateway transaction ids. Card UI/SDK integration is Planned via PSP (e.g. Razorpay) — confirm SAQ-A/A-EP with QSA at production payment launch.

## 4. Gaps & remediation priority

| Gap | Priority | Action |
| --- | --- | --- |
| No automated prod backups verified | High | Implement + drill BACKUP_RESTORE |
| No formal DSR tooling | Medium | Support playbook + admin export |
| Dependency CVE SLA | Medium | DEPENDENCY_MANAGEMENT cadence |
| Multi-role AuthZ | Medium | ADR-026 implementation |
| TLS everywhere | High for prod | Edge termination |

## 5. Review cadence

Quarterly review of this matrix by Security + Engineering lead. Update Status column when controls ship.

## 6. References

- [SECURITY.md](./SECURITY.md)
- [audit/AUDIT_REPORT.md](./audit/AUDIT_REPORT.md)
