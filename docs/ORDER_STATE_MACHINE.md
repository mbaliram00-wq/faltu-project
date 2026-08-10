# Order State Machine

**Last Updated:** 2026-07-25
**Status: Implemented (core graph + return/cancel/settle)** — Stages 6–11 financial close path

> **Live code:** `packages/modules/order/src/state-machine.ts` + `repository.updateOrderStatus` (appends `OrderEvent`).
> **HTTP:** `PATCH /orders/:id/status` with body `{ "status": "<NEXT>" }` — owner or admin only; see [API.md](./API.md).
> Missing order, wrong owner, or illegal transition → **404** `NOT_FOUND` (not 409).
> Side effects (notifications, dispatch, sagas) described below may be **Planned** beyond the event row write.

## Stage 1 create → pay sequence

```mermaid
sequenceDiagram
  participant C as Client (JWT)
  participant O as POST /orders
  participant P as POST /payments/*
  participant DB as PostgreSQL
  C->>O: create order + items
  O->>DB: Order CREATED + OrderItems
  O-->>C: Order
  C->>P: checkout { orderId, amountPaisa }
  P->>DB: Payment PENDING
  P-->>C: Payment
  C->>P: confirm { gatewayTxId }
  P->>DB: Payment CONFIRMED (idempotent)
  Note over C,O: Status transitions via PATCH /orders/:id/status + OrderEvent
```

## State Graph

```
               ┌──────────────────────────────────────────────────────┐
               │                                                      │
               ▼                                                      │
         ┌──────────┐    ┌───────────────┐    ┌──────────────────┐   │
         │ CREATED  │───►│PENDING_PAYMENT│───►│PAYMENT_CONFIRMED │   │
         └────┬─────┘    └──────┬────────┘    └────────┬─────────┘   │
              │                 │                      │              │
               │                 │                      ▼              │
               │                 │                 ┌──────────────┐   │
               │                 │                 │STORE_ACCEPTED│   │
               │                 │                 └──────┬───────┘   │
               │                 │                      │              │
               │                 │                      ▼              │
               │                 │                 ┌──────────┐       │
               │                 │                 │ PICKING  │       │
               │                 │                 └────┬─────┘       │
              │                 │                      │              │
              │                 │                      ▼              │
              │                 │                 ┌──────────┐       │
              │                 │                 │ PACKED   │       │
              │                 │                 └────┬─────┘       │
              │                 │                      │              │
              │                 │                      ▼              │
              │                 │                 ┌──────────┐       │
              │                 │                 │ ASSIGNED │       │
              │                 │                 └────┬─────┘       │
              │                 │                      │              │
              │                 │                      ▼              │
              │                 │                 ┌──────────┐       │
              │                 │                 │PICKED_UP │       │
              │                 │                 └────┬─────┘       │
              │                 │                      │              │
              │                 │                      ▼              │
              │                 │                 ┌──────────┐       │
              │                 │                 │IN_TRANSIT│       │
              │                 │                 └────┬─────┘       │
              │                 │                      │              │
              │                 │               ┌──────┴──────┐       │
              │                 │               ▼             ▼       │
              │                 │         ┌──────────┐  ┌──────────┐ │
              │                 │         │ DELIVERED│  │FAILED_   │ │
              │                 │         │          │  │DELIVERY  │ │
              │                 │         └────┬─────┘  └────┬─────┘ │
              │                 │              │             │       │
              │                 │              ▼             ▼       │
              │                 │         ┌──────────┐  ┌──────────┐ │
              │                 │         │SETTLEMENT│  │RE_ATTEMPT│ │
              │                 │         │_PENDING  │  └────┬─────┘ │
              │                 │         └────┬─────┘       │       │
              │                 │              │             │       │
              │                 │              ▼             ▼       │
              │                 │         ┌──────────┐    ┌──────────┐│
              │                 │         │ SETTLED  │    │ RETURNED ││
              │                 │         └──────────┘    └──────────┘│
              │                 │                            │       │
              │                 ▼                            ▼       │
              │         ┌──────────┐    ┌──────────┐                 │
              │         │CANCELLED │    │ REFUNDED │                 │
              │         └──────────┘    └──────────┘                 │
              │                                                      │
              └──────────────────────────────────────────────────────┘
```

## State Definitions

| State | Meaning | Owner | SLA / Timeout | | --- | -------|---------|-------|-----| | `CREATED` | Order created, payment not yet
initiated | Buyer | 15 min (auto-cancel) | | `PENDING_PAYMENT` | Payment session opened, awaiting completion | System | — | |
`PAYMENT_CONFIRMED` | Payment captured, store notified | Store | 90s acceptance | | `STORE_ACCEPTED` | Store/partner accepted the order | Store | — | | `PICKING` | Picker actively
collecting items | Picker | < 5 min | | `PACKED` | All items bagged on handoff shelf | Picker | N/A | | `ASSIGNED` |
Rider assigned to pickup | Rider | 60s acceptance | | `PICKED_UP` | Rider has the package | Rider | N/A | | `IN_TRANSIT`
| Rider en route to Buyer | Rider | < 10 min total | | `DELIVERED` | Customer received order | Rider | N/A | |
`FAILED_DELIVERY` | Rider unable to deliver | System | Triggers retry workflow | | `RE_ATTEMPT` | Second delivery
attempt scheduled | System | < 30 min | | `SETTLEMENT_PENDING`
| Awaiting payout calculation | System | < 5 min | | `SETTLED` | Payout processed | System | N/A | | `CANCELLED` | Order
cancelled (pre-delivery) | System | N/A | | `REFUNDED` | Payment returned to buyer | System | N/A | | `RETURNED` | Package
returned to store | Rider | N/A | | `REJECTED` | Return refused by ops (terminal; order stays delivered) | System | N/A | | `RETURN_REQUESTED` | Return refused → `REJECTED` | Ops (admin/support) | N/A |

> **ARCHIVED is not a domain state.** Data archival (> 90 days) is handled by `pg_partman` monthly partitioning and
> PostgreSQL partition pruning — not by the state machine. Archived orders have the state machine status they had at
> archival time. The `order_events` table is partitioned by month; queries against old orders are automatically
> pruned at the partition level.

## Transition Validators

The state machine uses Rust's enum system — invalid states are unrepresentable at compile time:

```rust
#[derive(Debug, Clone, PartialEq)]
pub enum OrderState {
    Created,
    PendingPayment,
    PaymentConfirmed,
    StoreAccepted,
    Picking,
    Packed,
    Assigned,
    PickedUp,
    InTransit,
    Delivered,
    FailedDelivery,
    ReAttempt,
    Returned,
    Cancelled,
    Refunded,
    SettlementPending,
    Settled,
}

pub struct ValidationContext {
    pub payment_initiated: bool,
    pub payment_captured: bool,
    pub store_accepted: bool,
    pub ttl_expired: bool,
    pub user_initiated: bool,
}

pub type ValidationResult = Result<(), TransitionError>;

pub trait TransitionValidator {
    fn validate(&self, ctx: &ValidationContext) -> ValidationResult;
}

// Every valid transition is an explicit struct implementing the trait.
// Invalid transitions (e.g., Created → Delivered) are not implementable
// — the compiler rejects them.

pub struct CreatedToPendingPayment;
impl TransitionValidator for CreatedToPendingPayment {
    fn validate(&self, ctx: &ValidationContext) -> ValidationResult {
        if !ctx.payment_initiated {
            return Err(TransitionError::new("Payment not initiated"));
        }
        if ctx.ttl_expired {
            return Err(TransitionError::new("Order TTL expired"));
        }
        Ok(())
    }
}

pub struct CreatedToCancelled;
impl TransitionValidator for CreatedToCancelled {
    fn validate(&self, ctx: &ValidationContext) -> ValidationResult {
        if !ctx.user_initiated && !ctx.ttl_expired {
            return Err(TransitionError::new("Not cancellable"));
        }
        Ok(())
    }
}

pub struct PendingPaymentToPaymentConfirmed;
impl TransitionValidator for PendingPaymentToPaymentConfirmed {
    fn validate(&self, ctx: &ValidationContext) -> ValidationResult {
        if !ctx.payment_captured {
            return Err(TransitionError::new("Payment not captured"));
        }
        Ok(())
    }
}

pub struct PaymentConfirmedToStoreAccepted;
impl TransitionValidator for PaymentConfirmedToStoreAccepted {
    fn validate(&self, ctx: &ValidationContext) -> ValidationResult {
        if !ctx.store_accepted {
            return Err(TransitionError::new("Store has not accepted"));
        }
        Ok(())
    }
}
// ... every transition is explicitly declared as a named struct + trait impl
```

## Transition Rules

| From | To | Validators | Side Effects | | --- | ------|----|------------|--------------| | CREATED | PENDING_PAYMENT |
Payment initiated, TTL not expired | Create payment session | | CREATED | CANCELLED | User-initiated or TTL expired |
Release any soft reservations | | PENDING_PAYMENT | PAYMENT_CONFIRMED | Payment captured | Reserve inventory, notify
store | | PENDING_PAYMENT | CANCELLED | User-initiated | Release soft reservations | | PAYMENT_CONFIRMED | STORE_ACCEPTED |
Store accepted within 90s | Notify picker, start pick SLA timer | | STORE_ACCEPTED | PICKING |
Picker assigned to order | Assign picker | | PAYMENT_CONFIRMED | CANCELLED | Store has NOT
accepted | Release inventory, notify buyer | | PICKING | PACKED | All items picked or substituted | Notify dispatch,
stop pick SLA timer | | PACKED | ASSIGNED | Rider assigned | Notify rider, start pickup SLA timer | | ASSIGNED |
PICKED_UP | Rider at store, scanned pickup | Update rider status to busy | | PICKED_UP | IN_TRANSIT | Rider moving
towards Buyer | Start ETA tracking | | IN_TRANSIT | DELIVERED | Rider confirmed delivery | Trigger payout saga | |
IN_TRANSIT | FAILED_DELIVERY | Rider unable to deliver | Trigger delivery failure saga | | FAILED_DELIVERY | RE_ATTEMPT
| New rider assigned | Notify buyer of delay | | FAILED_DELIVERY | RETURNED | Rider returning to store | Update
inventory | | DELIVERED | SETTLEMENT_PENDING | Payout service notified | Async payout calculation | | SETTLEMENT_PENDING
| SETTLED | Payout processed | Financial ledger updated | | ANY (pre-delivery) | CANCELLED | Valid per-state rules |
Release inventory, refund if paid | | DELIVERED | REFUNDED | Refund approved | Execute refund saga | | `RETURNED` | SETTLEMENT_PENDING | Package returned to store | Start payout calculation | | `RETURN_REQUESTED` | `REJECTED` | Return refused (inspect rejected / admin REJECTED override) | Order terminal; no refund |

## Implementation Package

### `faltu-order-state-machine` (Rust crate)

```rust
// Core exports
pub struct OrderStateMachine {
    validators: HashMap<(OrderState, OrderState), Box<dyn TransitionValidator>>,
    side_effects: HashMap<(OrderState, OrderState), Vec<Box<dyn Fn(&str) -> BoxFuture<'_, ()>>>>,
}

impl OrderStateMachine {
    pub fn new() -> Self { /* ... */ }

    pub async fn transition(
        &self,
        order_id: &str,
        from: OrderState,
        to: OrderState,
        ctx: &ValidationContext,
    ) -> TransitionResult {
        let key = (from, to);
        match self.validators.get(&key) {
            Some(validator) => {
                validator.validate(ctx)?;
                if let Some(effects) = self.side_effects.get(&key) {
                    for effect in effects {
                        effect(order_id).await;
                    }
                }
                Ok(())
            }
            None => Err(TransitionError::new("Invalid transition")),
        }
    }

    pub fn can_transition(&self, from: &OrderState, to: &OrderState) -> bool {
        self.validators.contains_key(&(from.clone(), to.clone()))
    }

    pub fn valid_next_states(&self, state: &OrderState) -> Vec<OrderState> {
        self.validators.keys()
            .filter(|(from, _)| from == state)
            .map(|(_, to)| to.clone())
            .collect()
    }
}

// Side-effect registration via builder pattern
pub struct StateMachineBuilder {
    validators: HashMap<(OrderState, OrderState), Box<dyn TransitionValidator>>,
    side_effects: HashMap<(OrderState, OrderState), Vec<Box<dyn Fn(&str) -> BoxFuture<'_, ()>>>>,
}

impl StateMachineBuilder {
    pub fn on_transition<F>(mut self, from: OrderState, to: OrderState, effect: F) -> Self
    where
        F: Fn(&str) -> BoxFuture<'_, ()> + 'static,
    {
        self.side_effects.entry((from, to)).or_default().push(Box::new(effect));
        self
    }

    pub fn build(self) -> OrderStateMachine {
        OrderStateMachine {
            validators: self.validators,
            side_effects: self.side_effects,
        }
    }
}
```

### Usage in Order Service (FFI boundary)

The Order Service calls into the Rust state machine via a thin FFI layer:

```rust
use faltu_order_state_machine::{OrderStateMachine, OrderState, ValidationContext};

pub async fn confirm_order(
    machine: &OrderStateMachine,
    order_id: &str,
) -> Result<(), TransitionError> {
    let ctx = ValidationContext {
        payment_captured: true,
        ..Default::default()
    };
    machine.transition(
        order_id,
        OrderState::PendingPayment,
        OrderState::PaymentConfirmed,
        &ctx,
    ).await
}

// Side-effects registered at build time:
machine = StateMachineBuilder::new()
    .with_validator(/* ... */)
    .on_transition(
        OrderState::PaymentConfirmed,
        OrderState::StoreAccepted,
        |order_id| {
            Box::pin(async move {
                sla_timer_stop("store_acceptance", order_id).await;
            })
        },
    )
    .on_transition(
        OrderState::StoreAccepted,
        OrderState::Picking,
        |order_id| {
            Box::pin(async move {
                notify_picker(order_id).await;
                sla_timer_start("pick", order_id, 300).await;
            })
        },
    )
    .build();
```

## Audit Trail

Every transition is recorded in `order_events`:

| Column | Type | Example | | --- | --------|------|---------| | id | UUID | `evt_abc123` | | order_id | UUID |
`ord_xyz789` | | from_state | VARCHAR | `PAYMENT_CONFIRMED` | | to_state | VARCHAR | `PICKING` | | actor | VARCHAR |
`system` / `rider_42` / `buyer_7` | | reason | VARCHAR | `Store accepted order` | | metadata | JSONB |
`{ "storeAcceptanceMs": 45000 }` | | created_at | TIMESTAMPTZ | `2026-07-17T10:30:00Z` |

This table is:

- **Append-only** — no updates, no deletes.
- **Partitioned** by month (`pg_partman`).
- **Indexed** on `order_id` + `created_at` (B-tree) and `created_at` (BRIN). BRIN is 100-1000x smaller than B-tree for this append-only, time-ordered table and is used by the SLA cron's time-range scan.
- **Source of truth** for order history, SLA compliance, and debugging.

## SLA Violation Detection

| Metric | Target | What triggers alert | | --- | --------|--------|-------------------| | Payment to confirmation | < 5
min | Order in CREATED > 5 min | | Store acceptance | < 90s | Order in PAYMENT_CONFIRMED > 90s | | Picking time | < 5
min | Order in PICKING > 5 min | | Rider acceptance | < 60s | Order in ASSIGNED > 60s | | Total delivery time | < 10 min
| Order in IN_TRANSIT > 10 min | | Settlement | < 5 min | Order in SETTLEMENT_PENDING > 5 min |

SLAs are checked by a cron job every minute. Violations are:

> **Note:** The CREATED state has a 15-minute auto-cancel TTL (timeout). The 5-minute alert below does NOT cancel the
> order — it pages ops to investigate. The auto-cancel fires at 15 min if payment is still not initiated.

1. Logged to `sla_violations` table.
2. Notified to Ops via dashboard (real-time tile).
3. Escalated if consecutive violations exceed threshold (e.g., 3 SLA violations in 10 min triggers PagerDuty).
