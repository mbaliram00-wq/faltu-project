# ADR-001: Firebase over Custom WebSocket Infrastructure

**Status:** Superseded by ADR-020 **Date:** 2026-03-15 (superseded 2026-07-17)

## Context

WerOne requires real-time state propagation to 5 mobile apps simultaneously — order state, rider location, stock
updates. Building a custom WebSocket layer requires:

- Connection management across unstable mobile networks
- Reconnection logic with state reconciliation
- Horizontal scaling of WebSocket servers
- Client-side SDK for all 5 apps

## Decision

Use Firebase Firestore listeners for real-time sync. Firebase Auth for authentication across all app surfaces.

## Consequences

- **Gain:** Zero infrastructure for real-time. Sub-second updates out of the box. Auth with phone OTP built in.
- **Lose:** Cost scales with read/write volume (not connections). At ~10k concurrent sessions, Firestore becomes expensive.
- **Migration path:** Stage 2 replaces Firestore listeners with WebSocket push layer (Pub/Sub). Firebase Auth stays.
