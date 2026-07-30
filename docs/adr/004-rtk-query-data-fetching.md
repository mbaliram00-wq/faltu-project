# ADR-004: RTK Query as Sole Data Fetching Layer

**Status:** Accepted **Date:** 2026-03-20

## Context

Multiple data fetching approaches were being used: raw `fetch`, Firestore direct reads from UI components, custom hooks
with `useState`. This created cache incoherence — the buyer app would show stale order data because one component used
Firestore and another used REST.

## Decision

All data fetching goes through RTK Query in `@faltu/api`. No raw `fetch`. No raw Firestore reads in UI components. RTK
Query manages cache invalidation via a tag system.

## Consequences

- **Gain:** Single cache. Optimistic updates work correctly. Error normalization is centralized. Retry logic is consistent.
- **Lose:** More boilerplate per endpoint. Firestore real-time listeners need to be bridged into RTK Query (streaming queries).
- **Enforcement:** Auditor checks for Firestore in UI and raw fetch violations fail CI.
