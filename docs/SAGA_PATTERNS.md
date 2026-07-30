# Saga Patterns & Workflow Orchestration

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> WerOne uses two saga approaches: **choreography** (via Redpanda event bus) for simple fire-and-forget flows, and
> **orchestration** (via Temporal) for complex multi-step flows requiring retries, timeouts, and human-in-loop.

## When to Use Each

| Flow | Approach | Why | | --- | ------|----------|-----| | Order confirmed → notify rider | Choreography |
Fire-and-forget, no compensation needed | | Order delivered → trigger payout | Choreography | Simple trigger, idempotent
| | Refund: payment → order → notification → audit | Orchestration | Multi-step, needs rollback on failure | | Delivery
failed: retry → escalate → refund | Orchestration | Human-in-loop, timeouts, complex state | | Multi-Vendor Order |
Orchestration | Each Partner is a sub-saga with compensation |

## Choreography Saga (Redpanda)

### Event Bus Architecture

```
Order Service ──publish──► Redpanda Topic ──consume──► Notification Service
                    │                                    │
                    ├──consume──► Dispatch Service        │
                    │                                    │
                    └──consume──► Payout Service          │
                                                          │
                                                          ▼
                                                     FCM Push
```

### Event Topics

| Topic | Publisher | Consumers | Schema | | --- | -------|-----------|-----------|--------| | `order.created` | Order |
Notification, Analytics | `{ orderId, storeId, amount }` | | `order.confirmed` | Order | Picker, Inventory |
`{ orderId, storeId, items[] }` | | `order.picked` | Picker | Dispatch | `{ orderId, storeId }` | | `order.delivered` |
Order | Payout, Notification, Analytics | `{ orderId, riderId, storeId }` | | `payment.captured` | Payment | Order |
`{ orderId, transactionId, amount }` | | `payment.failed` | Payment | Order | `{ orderId, reason }` |

### Compensation Events

| Forward Event | Compensation Event | Trigger | | --- | ---------------|-------------------|---------| |
`inventory.reserved` | `inventory.reservation_expired` | TTL timeout (10 min) | | `order.confirmed` | `order.cancelled`
| Payment failure / store rejection | | `rider.assigned` | `rider.assignment_revoked` | Rider timeout / rejection |

## Orchestration Saga (Temporal)

### Why Temporal?

| Feature | Benefit for WerOne | | --- | ---------|-------------------| | Deterministic replay | Saga resumes exactly
where it left off after service restart | | Infinite timers | "Wait 30 min for rider assignment, then escalate" | |
Human-in-loop | "Pause saga, wait for Ops decision, resume with choice" | | Compensation | Automatic rollback workflow
on failure | | Visibility | Web UI for all running sagas, their state, and stack traces |

### Temporal Cluster Setup

- **Self-hosted** Temporal Server (Docker/K8s) per city cluster.
- **Worker** per service (Order Worker, Payment Worker, Payout Worker).
- **Namespace:** `faltu-{env}-{city}` (e.g., `faltu-prod-gurgaon`).

## Key Sagas

### Saga 1: Refund Flow

```text
Buyer requests refund
    │
    ▼
RefundWorkflow (Temporal)
    │
    ├─ 1. Validate refund eligibility
    │     └─ On invalid → return error, end workflow
    │
    ├─ 2. Execute refund in Payment service
    │     └─ On failure → retry (3x, exponential backoff) → escalate to Ops
    │
    ├─ 3. Update order status to REFUNDED
    │     └─ Via Order service HTTP API
    │
    ├─ 4. Send notification to buyer
    │     └─ Fire-and-forget via event bus
    │
    ├─ 5. Log OrderEvent audit trail
    │     └─ Write to audit_log table
    │
    └─ 6. Complete
```

**Compensation:** If step 2 fails after all retries, workflow enters `WAITING_FOR_OPS` state. Ops manually refunds via
admin panel and resumes workflow at step 3.

### Saga 2: Delivery Failure

```text
Delivery failed (rider marked as FAILED_DELIVERY)
    │
    ▼
DeliveryFailureWorkflow (Temporal)
    │
    ├─ 1. Wait 5 minutes (rider might retry)
    │
    ├─ 2. Check delivery status
    │     ├─ If DELIVERED → end workflow (false alarm)
    │     └─ If still FAILED → continue
    │
    ├─ 3. Notify Ops via dashboard + Slack
    │     └─ Workflow pauses, waiting for Ops decision
    │
    ├─ 4. Ops decides:
    │     ├─ Re-attempt dispatch → assign new rider, workflow ends
    │     ├─ Cancel & refund → execute RefundWorkflow
    │     └─ Manual delivery → mark as special handling, workflow ends
    │
    └─ 5. Log outcome
```

### Saga 3: Multi-Vendor Order

```text
Order contains items from Vendor A (food) + Vendor B (groceries)
    │
    ▼
MultiVendorWorkflow (Temporal)
    │
    ├─ For each Partner:
    │     ├─ Execute VendorSaga(vendorId)
    │     │     ├─ Notify Partner
    │     │     ├─ Wait for acceptance (90s timeout)
    │     │     ├─ Wait for preparation/picking
    │     │     └─ Signal "ready_for_pickup"
    │     └─ On timeout → cancel Partner's items
    │
    ├─ Wait for ALL Partners to signal ready
    │
    ├─ Assign single rider (both pickups on same route)
    │
    └─ Deliver
```

## Saga Implementation Rules

1. **Every saga step is idempotent.** Use `idempotentOperation()` with deterministic keys.
2. **Compensation is mandatory.** Every forward action must have a compensating action defined.
3. **No side effects in replay.** Temporal replays the workflow. Side effects (HTTP calls, DB writes) must use
   Temporal's `Activity` abstraction.
4. **Timeouts are explicit.** Every `Wait` has a max duration. No infinite waits.
5. **Saga state is queryable.** Ops can query any running saga's current state via Temporal's `Query` method.

## Redpanda vs Temporal Decision Matrix

| Criteria | Redpanda (Choreography) | Temporal (Orchestration) | | --- |
----------|------------------------------|--------------------------| | Complexity | Simple fire-and-forget | Complex
multi-step flows | | State management | Event log only | Full workflow state | | Retries | Manual (consumer retry) |
Built-in (exponential backoff, max retries) | | Human-in-loop | Not supported | Native (Signal + Query) | |
Observability | Redpanda Console + CLI + custom tooling | Web UI, CLI, metrics | | Infrastructure | Redpanda (Kafka
API-compatible) | Temporal Server (new deployment) | | Latency | Sub-3ms | ~10ms per activity | | Cost | Marginal
(existing Redpanda) | Temporal Server workers (additional compute) |
