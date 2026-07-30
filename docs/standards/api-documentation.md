# Enterprise API Documentation Excellence Standard

**Last Updated:** 2026-07-24
**Status: Implemented**

> Normative documentation standard. See [README.md](./README.md).


**Effective:** 2026-07-24
**Applies to:** `docs/API.md`, `docs/openapi.yml`, and all public API surface documentation
**Parent framework:** [documentation-excellence.md](./documentation-excellence.md)
**Checklist:** [documentation-quality.md](./documentation-quality.md)

---

## Purpose

Continuously improve API documentation until it becomes the single authoritative source of truth for API consumers, backend engineers, frontend developers, SDK maintainers, QA engineers, DevOps engineers, technical writers, and external integrators.

Documentation must eliminate ambiguity, minimize onboarding time, reduce integration errors, and enable developers to implement, debug, maintain, and evolve API integrations without additional clarification.

---

## Quality Pillars

API documentation must be:

| Pillar | Requirement |
| --- | --- |
| **Accurate** | Every statement matches the current implementation |
| **Complete** | Every public endpoint and supported workflow is covered |
| **Clear** | Unambiguous terminology, active voice, short paragraphs |
| **Consistent** | Uniform naming, schemas, status codes, and formatting |
| **Correct** | Technically sound and verifiable |
| **Concise** | No marketing language, filler, or duplicate content |
| **Discoverable** | Logical hierarchy, table of contents, cross-links |
| **Actionable** | Copy-paste examples that succeed against a running server |
| **Maintainable** | Easy to update when the API evolves |
| **Versioned** | Docs state which API/release they describe |
| **Testable** | Examples and schemas can be validated against the API |
| **Production-Ready** | Safe defaults, security, rate limits, error recovery |
| **Enterprise-Ready** | Usable by teams of varying experience without tribal knowledge |
| **Future-Proof** | Deprecation, compatibility, and known limitations are explicit |

Every statement must be technically correct, implementation-aligned, and easy to verify.

**Rule:** Prefer documenting less that is true over documenting more that is aspirational. Target-state APIs belong in roadmap or ADR documents, not in the public API reference, unless clearly labeled as **not implemented**.

---

## Information Architecture

Organize documentation using a logical hierarchy. Include only sections that are relevant. Never leave placeholder sections.

Recommended structure (omit sections that do not apply):

1. Overview
2. Purpose
3. Scope
4. Intended Audience
5. Base URL
6. API Version
7. Versioning Strategy
8. Authentication
9. Authorization
10. Request Lifecycle
11. Common Headers
12. Content Types
13. Rate Limiting
14. Error Handling
15. Pagination
16. Filtering
17. Sorting
18. Searching
19. Idempotency
20. Webhooks
21. File Uploads
22. Endpoints
23. SDK Support
24. Changelog
25. Deprecation Policy
26. Version Compatibility
27. Security Considerations
28. Troubleshooting
29. FAQ
30. References

---

## Endpoint Documentation Standard

Every endpoint must include the following when applicable.

### Identification

- Endpoint name
- Purpose
- Description
- HTTP method
- URL
- API version (or explicit “unversioned path” statement)

### Authentication and Authorization

- Authentication requirements
- Authorization requirements
- Required permissions, scopes, or roles

### Request Specification

- Required and optional headers
- Path parameters
- Query parameters
- Request body schema
- Validation rules and constraints
- Supported content types
- Default values and allowed values

Clearly distinguish required vs optional fields.

### Response Specification

- Success responses and schemas
- Field descriptions, data types, nullability
- Default values
- Pagination metadata and links (if applicable)

Never document response fields the API does not return. Never omit fields the API does return.

### Error Documentation

For every realistic error, document:

| Field | Description |
| --- | --- |
| HTTP status | e.g. `401`, `404` |
| Error code | Machine-readable `error.code` |
| Message | Human-readable `error.message` pattern |
| Cause | What triggers the error |
| Resolution | How the client should fix or recover |
| Retry guidance | Safe to retry? After how long? |
| Related validation | Schema rules that produce the error |

### Operational Notes

Where applicable:

- Rate limits
- Idempotency behavior
- Caching
- Timeouts
- Eventual consistency
- Side effects
- Performance considerations
- Related endpoints

### Examples

Every endpoint should include realistic, production-like examples that match documented schemas exactly:

- Request example
- Success response
- Error response
- Authentication example (when auth is required)
- Pagination / filtering / sorting / search / upload examples when those features exist

Provide implementation examples for:

- cURL
- JavaScript / TypeScript
- Python

---

## Writing Standards

Use professional technical English:

- Active voice
- Clear headings
- Short paragraphs
- Precise terminology
- Consistent formatting
- Implementation-focused explanations

Avoid:

- Marketing language
- Ambiguous wording
- Unexplained acronyms
- Internal implementation details that do not help consumers
- Duplicate information
- Speculation about unimplemented behavior

Explain what, why, how, and when where appropriate.

---

## Visual Communication

Use diagrams only when they improve comprehension (auth flow, request lifecycle, webhooks, sequence diagrams).

Use tables for parameters, headers, status codes, error codes, version compatibility, and rate limits.

Keep visuals synchronized with the implementation.

---

## Consistency Standards

Maintain consistency across:

- Endpoint naming and URI patterns
- HTTP methods
- Parameter and field naming
- Request and response schemas
- Status code usage
- Error formats
- Terminology
- Examples
- Markdown formatting and heading hierarchy

The documentation must accurately reflect the current implementation in:

- `apps/backend/monolith/src/server.ts`
- `packages/modules/*/src/routes.ts`
- `packages/modules/*/src/validators.ts`
- `packages/utils/src/{auth,error,validate}.ts`
- `docs/openapi.yml`

---

## Contract Sources of Truth

| Artifact | Role |
| --- | --- |
| **`docs/openapi.yml`** | Machine-readable contract for implemented endpoints |
| **`docs/API.md`** | Human-readable developer reference (this standard) |
| **Route handlers + Zod validators** | Runtime truth; docs must not contradict them |

Workflow when changing the API:

1. Update validators and handlers.
2. Update `docs/openapi.yml` in the same change.
3. Update `docs/API.md` endpoint sections and examples.
4. Update `docs/API_CONTRACT_MATRIX.md` (route ID + operationId).
5. Update integration tests that assert status codes and shapes.
6. Run `pnpm check:api-contract` (included in `pnpm eco gate`).
7. Note breaking changes in changelog / deprecation sections.

---

## Final Validation Checklist

Before publishing API documentation, verify:

- [ ] Accurately reflects the current API implementation
- [ ] Covers every public endpoint and supported workflow
- [ ] Documents authentication, authorization, permissions, and security
- [ ] Explains all request parameters, validation rules, and response fields
- [ ] Includes complete request, response, and error examples
- [ ] Documents pagination, filtering, sorting, searching, rate limiting, and versioning **only where implemented**
- [ ] Contains realistic, copy-paste-ready examples (cURL, TypeScript, Python)
- [ ] Has no outdated, contradictory, or undocumented public behavior
- [ ] Uses consistent terminology, formatting, and structure
- [ ] Enables a developer to integrate without external clarification
- [ ] OpenAPI paths, methods, and schemas match `API.md` and code

If any requirement is not satisfied, continue refining until the API documentation is the definitive reference for every API consumer.
