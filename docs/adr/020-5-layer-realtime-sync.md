# ADR-020: 5-Layer Real-Time Sync Stack over Firestore Listeners

**Status:** Accepted **Date:** 2026-07-17

## Context

Firestore `onSnapshot` listeners work for MVP but don't scale beyond ~10K concurrent sessions. Read costs dominate at scale, and Firestore has no service-side streaming support.

## Decision

Replace Firestore listeners with the 5-layer sync stack proven by DoorDash, Swiggy, and Blinkit:

```
Layer 1: Distributed State Machine — OCC with version/condition expressions per entity
Layer 2: Transactional Outbox — same-DB-tx write → CDC via Debezium → Redpanda
Layer 3: WebSocket Fan-Out — cross-node pub/sub via Redis Pub/Sub
Layer 4: Client-Side Resilience — sequence numbers + delta sync on reconnect
Layer 5: Protocol Choice — WebSocket for GPS, SSE for status, gRPC for internal
```

## Consequences

- **Gain:** Predictable cost (WebSocket connections vs Firestore read ops). Sub-100ms end-to-end latency. Service-side streaming (services can consume events directly). Connection lifecycle management (reconnect, resync, heartbeat, stale detection).
- **Lose:** Operational complexity of managing WebSocket gateway nodes. Connection state management (50K connections/node → 10-20 gateway nodes at peak). Client SDK changes across all 5 apps.
- **Protocol decision matrix:** WebSocket for bidirectional (rider tracking + order cancellation), SSE for unidirectional (Buyer status updates), gRPC streams for internal service communication.
