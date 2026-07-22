# ADR-NNN: Title

**Status:** Proposed | Accepted | Superseded | Deprecated **Date:** YYYY-MM-DD **Last Updated:** YYYY-MM-DD **Author:**
Name **Cross-reference:** [ADR-XXX](NNN-some-title.md), [Related Doc](../SOME_DOC.md)

## Context

What is the problem we are solving? What are the constraints, forces, and trade-offs at play? Include relevant
background, current system behavior, and why this decision needs to be made now.

**Key questions to answer:**

- Why is this change needed?
- What happens if we don't do it?
- Who is affected by this decision?

## Decision

What did we decide? State the decision clearly and unambiguously. Include the specific technology, pattern, or approach
chosen.

```typescript
// Optional: code snippet showing the API surface or key interface
interface DecisionExample {
  chosen: string;
  rejected: string[];
  rationale: string;
}
```

## Consequences

### Positive

- What do we gain?
- What becomes easier?
- What new capabilities open up?

### Negative

- What do we lose?
- What becomes harder?
- What risks are introduced?

### Neutral

- What changes about how we work?
- What needs to be monitored?

## Alternatives Considered

| Alternative | Reason for Rejection                              |
| ----------- | ------------------------------------------------- |
| Option A    | Does not meet requirement X because...            |
| Option B    | Too complex for current stage; revisit at Stage N |
| Option C    | Vendor lock-in concern                            |

## Migration Plan (if applicable)

1. **Phase 1** — Shadow mode: run both old and new, compare outputs
2. **Phase 2** — Feature flag rollout: 1% → 10% → 25% → 50% → 100%
3. **Phase 3** — Cleanup: remove old code path, archive feature flag

## Reference

- [RFC/ADR/External Link]
- [Related ADR](NNN-some-title.md)
- [Design Doc](../SOME_DOC.md)
