# Documentation Quality Standard (Checklist)

**Last Updated:** 2026-11-23
**Status: Implemented**
**Effective:** 2026-07-24
**Normative framework:** [documentation-excellence.md](./documentation-excellence.md)
**API specialty:** [api-documentation.md](./api-documentation.md)
**Status enum:** `Implemented` · `Partial` · `Planned` · `Historical`. Mark superseded documents `Historical`, with an explicit replacement link. Never invent free-form values.

This page is the short operational checklist. The full mission, philosophy, lifecycle, and definition of done live in the excellence framework.

---

## Quality Pillars (quick reference)

| Pillar | Check |
| --- | --- |
| Accurate | Matches implementation; Planned content labeled |
| Complete | What / why / how / when / where / who as needed |
| Clear | Active voice, short paragraphs, defined terms |
| Consistent | Same vocabulary as CONTEXT.md and sibling docs |
| Correct | Technically sound |
| Concise | No marketing, filler, or duplicate essays |
| Actionable | Reader can execute a procedure or integrate |
| Maintainable | Modular; links instead of copy-paste |
| Traceable | ADRs / code paths cited for decisions |
| Production-ready | Ops, security, failure modes when relevant |

---

## Status label (required near top)

```markdown
> **Status: Implemented | Partial | Planned | Historical** — one-line scope.
> **Last Updated:** YYYY-MM-DD
```

---

## Structure

Include only relevant sections. Prefer the ordered list in [documentation-excellence.md](./documentation-excellence.md#information-architecture). Omit placeholders.

Minimum for most engineering docs:

1. Title + status + last updated
2. Purpose / scope / audience (brief)
3. Main content (logical hierarchy)
4. Limitations or Planned work (if any)
5. References

---

## Must explain

- Assumptions, constraints, dependencies, limitations
- Normal path + failure + recovery where ops matter
- Decision rationale for non-obvious design
- Stable vs experimental vs deprecated

## Must avoid

- Claiming live behavior that does not exist in code
- Undocumented `/v1/*` or multi-service paths as current Stage 1 API
- Secrets in examples
- Unexplained acronyms
- Speculative “will” language without Planned label

---

## Visuals

Use Mermaid/tables only when they clarify. Keep synchronized with implementation or mark Planned.

---

## Practical guidance

Prefer copy-paste examples aligned with Stage 1:

- Local: `http://localhost:3000`
- Auth: `Authorization: Bearer <JWT>` (HS256 / `OTP_HMAC_SECRET`)
- Money: integer paisa
- IDs: UUIDs

Authoritative HTTP contract: [API.md](../API.md) + [openapi.yml](../openapi.yml).

---

## Review checklist (before merge)

- [ ] Technically accurate vs code
- [ ] Status label correct
- [ ] No contradictions with API.md / IMPLEMENTATION_STATUS.md for live claims
- [ ] Consistent terminology and formatting
- [ ] Rationale for important decisions
- [ ] Examples work or are clearly illustrative
- [ ] Assumptions, constraints, limitations stated
- [ ] Edge cases / failure notes where relevant
- [ ] No placeholders or obsolete paths
- [ ] Cross-links valid

```bash
pnpm check:api-contract   # if API surface touched
pnpm check:docs           # hygiene
```

If any item fails, revise until compliant with [documentation-excellence.md](./documentation-excellence.md).
