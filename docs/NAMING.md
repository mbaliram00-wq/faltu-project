# Brand & Package Naming

**Last Updated:** 2026-07-25
**Status: Implemented**

> **Related:** [MONOREPO.md](./MONOREPO.md) · [CONTEXT.md](./CONTEXT.md) · [README.md](../README.md)

---

## 1. Product vs packages

| Name | Meaning |
| --- | --- |
| **WerOne** | Product / platform name (docs, user-facing) |
| **`werone`** | Root npm package name (`package.json` `"name"`) |
| **`@faltu/*`** | Internal workspace package scope (historical codename retained for import stability) |

Examples: `@faltu/monolith`, `@faltu/modules/order`, `@faltu/utils`, `@faltu/db`.

**Do not** rename `@faltu/*` casually — it breaks every import. A future scope migration requires an explicit ADR.

## 2. Documentation filenames

| Kind | Convention |
| --- | --- |
| Living eng docs | `SCREAMING_SNAKE.md` (e.g. `DATA_MIGRATION.md`) |
| ADRs | `docs/adr/NNN-kebab-case.md` |
| App specs | `docs/apps/<kebab-name>.md` |
| Research | `TOPIC` or `TOPIC_YYYY-MM-DD.md` |

## 3. Status labels

Use only: **Implemented** · **Partial** · **Planned** · **Historical** · **Superseded**.

## 4. Money & domain terms

- Money fields: `*Paisa` integers ([ADR-005](./adr/005-paisa-arithmetic.md)).
- Domain language: [CONTEXT.md](./CONTEXT.md).

## 5. HTTP paths (Stage 1)

Unversioned: `/orders`, `/payments`, `/inventory`, `/health`. Planned `/v1` only when API versioning is enforced.

## 6. References

- [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md)
- [GOVERNANCE.md](./GOVERNANCE.md)
