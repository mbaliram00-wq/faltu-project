# Reverse Logistics & Returns Architecture

**Last Updated:** 2026-08-07  
**Status: Partial** — Stage 6 lite runtime + `/returns` lifecycle (2026-07-31): buyer request with reason/evidence → ops inspect (verified → refund+restock / rejected) → admin resolve override. **Partial-line returns live (2026-08-07):** `orderItemIds` on the request (validated against the order), `UNDERWEIGHT`/`MISSING` accepted on both the module and the order route, verified partial returns refund only the returned lines' purchase value (ledger `Payment.refundedAmountPaisa`). Pickup scheduling, AI classification remain target.

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md)

## Stage 6 lite (shipped)

| Piece | Behavior |
| --- | --- |
| Graph | `DELIVERED → RETURN_REQUESTED → RETURNED | REJECTED` |
| Request | `POST /orders/:id/return` buyer · 24h after DELIVERED · optional `reason` |
| Complete | `POST /orders/:id/return/complete` ops · restocks AVAILABLE |
| `/returns` lifecycle | `POST /returns` (request w/ evidence) · `GET /returns/:id` · `POST /returns/:id/cancel` · `POST /returns/:id/inspect` (ops, verified → refund+restock / rejected) · `POST /returns/:id/resolve` (admin override) |
| RTO path | Existing `FAILED_DELIVERY → RETURNED` still releases HARD |
| Flag | `buyer_returns` |
| Auto-refund (Stage 9) | Complete return → payment ledger `REFUNDED` (`auto_refund_on_return`) |
| Partial-line returns | `POST /returns` accepts `orderItemIds` (OrderItem uuids, max 50, validated ⊆ order); verified inspection refunds only the returned lines' purchase value (`refundAmountForLines` → `Payment.refundedAmountPaisa`, full refund when absent). `POST /orders/:id/return` accepts `UNDERWEIGHT`/`MISSING` codes. Underweight "difference × 2" math still target (needs pack-station weight capture) |

**Not yet:** pickup scheduling, PSP refund, FSSAI pipeline.


> Returns management, FSSAI claims processing, RTO handling, and quality assurance for WerOne's q-commerce platform.

---

## Why Reverse Logistics Matters

| Dimension | Impact | Industry Data |
|-----------|--------|---------------|
| FSSAI claims volume | 40,000+ claims/day (Swiggy Instamart) | Swiggy IVM + RQC (98.5% accuracy) |
| Return cost | ₹60-120/pickup | Industry benchmark |
| RTO rate | 3-8% of COD orders | Flipkart Minutes: 82% COD loss reduction |
| Customer trust impact | Returns experience = 2nd highest churn driver | Industry surveys |
| Regulatory risk | FSSAI 9 notices to Swiggy Instamart (Jul 2026) | Expired/rotten/contamination claims |

WerOne's first-mile constraint (2-3 km delivery radius) actually reduces RTO risk vs general e-commerce — distance is short, so failed deliveries are less likely. However, the 10-minute promise increases perishable quality risk.

---

## Returns Categorization

### Type A: Quality Complaint (Buyer-Initiated)

| Scenario | Frequency | Resolution |
|----------|-----------|------------|
| Damaged/spoiled item | High | Refund + auto-credit (₹20-50 coupon) |
| Expired product | Medium | Refund + FSSAI compliance report |
| Wrong item picked | Medium | Refund or replacement on next order |
| Underweight item | Medium | Partial refund (difference × 2) |
| Missing item | High | Refund line item |

**Target:** < 1% of orders result in claims (industry best practice).

### Type B: Failed Delivery (RTO)

| Scenario | Frequency | Resolution |
|----------|-----------|------------|
| Buyer unreachable | Low | Return to store → mark RETURNED state |
| Wrong address | Low | Return to store → charge restocking fee |
| Rider could not deliver | Very low | RE_ATTEMPT → RETURNED (max 2 retries) |

**Target:** < 1% RTO rate for prepaid, < 5% for COD.

### Type C: Regulatory Claim (FSSAI)

| Scenario | Penalty Risk | Resolution |
|----------|-------------|------------|
| Expired product delivery | ₹5L per incident | Full refund + compliance audit + FSSAI report |
| Contaminated food | ₹5L + potential closure | Full refund + health advisory + regulator notification |
| Weight fraud | ₹1L + reputational damage | Refund + weight verification process audit |
| Missing expiry date | Notice from FSSAI | Immediate corrective action + batch recall if needed |

---

## Returns Architecture

### Order State Machine Integration

```
DELIVERED ───────────────────────────────► RETURN_REQUESTED ──► RETURN_PICKED_UP ──► RETURNED
    │                                            │                                         │
    │                                            │ (Type A: quality)                       ▼
    │                                            │                                   SETTLEMENT_PENDING
    │                                            │                                         │
    │                                            ▼                                         ▼
    │                                      INSPECTION_PENDING                        REFUND_INITIATED
    │                                            │                                         │
    │                                            ├─ Auto-refund (no inspection needed)    ▼
    │                                            │                                    REFUNDED
    │                                            └─ Manual inspection → refund/reject
    │
    └── FAILED_DELIVERY ──► RE_ATTEMPT ──► RETURNED
                                              │
                                              ▼
                                        SETTLEMENT_PENDING
                                              │
                                              ▼
                                          REFUNDED (buyer) + STORE_CREDIT (partner deduction)
```

### Component: Returns Service

A lightweight service (or module within Order Service) managing the return lifecycle.

| Endpoint | Purpose |
|----------|---------|
| `POST /returns` | Initiate return request (buyer) |
| `GET /returns/:id` | Get return status |
| `POST /returns/:id/cancel` | Cancel pending return |
| `POST /returns/:id/inspect` | Record inspection result (ops) |
| `POST /returns/:id/resolve` | Resolve override (admin) |

### Data Model

> **Stage 6 lite reality:** the live `ReturnRequest` (`packages/modules/returns/src/types.ts`)
> has `orderId`, `reason`, `description`, `evidenceUrls`, **and `orderItemIds`** (partial-line
> returns live since 2026-08-07). Reason enum on the `/returns` module is 7 codes; the order
> route `POST /orders/:id/return` accepts the full 7-code set (`UNDERWEIGHT`/`MISSING` added
> 2026-08-07).

```typescript
interface ReturnRequest {
  id: string;
  orderId: string;
  orderItemIds: string[];
  reason: 'DAMAGED' | 'EXPIRED' | 'WRONG_ITEM' | 'UNDERWEIGHT' | 'MISSING' | 'QUALITY' | 'OTHER';
  description: string;
  evidenceUrls: string[];       // Photo/video upload from buyer
  status: ReturnStatus;
  inspectionResult?: {
    verified: boolean;
    inspectorNotes: string;
    images: string[];
    fssaiFlag: boolean;          // Requires FSSAI report
  };
  resolution?: {
    type: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED';
    amount: Paisa;
    couponAmount?: Paisa;
    notes: string;
  };
  createdAt: Date;
  resolvedAt?: Date;
}
```

### Return Status Lifecycle

> **Target design.** Live statuses are only `PENDING | CANCELLED | RESOLVED` (`returns/src/types.ts`).

```
PENDING → AWAITING_PICKUP → IN_TRANSIT → INSPECTING → RESOLVED
    ↓                                                        ↓
CANCELLED                                            REFUNDED / REPLACED / REJECTED
```

### Order-side effect of resolution

The order is the single source of truth for its own status — a return resolution
always drives the order out of `RETURN_REQUESTED` (never leaves it hanging):

| Resolution | Order transition | Effect |
|-----------|------------------|--------|
| `REFUND` (inspect verified / admin override) | `RETURN_REQUESTED → RETURNED` | Restock + ledger refund (partial-line: returned lines only) |
| `REJECTED` (inspect refused / admin override) | `RETURN_REQUESTED → REJECTED` | Terminal; order stays delivered, no refund. Inspect `notes` / resolve `notes` become the order event note |
| `REPLACEMENT` / `COUPON` | — | ReturnRequest resolved; order remains `RETURN_REQUESTED` pending the replacement/coupon flow (not in this build) |

Driven by the `rejectOrder` dependency wired from the monolith (`/returns/:id/inspect`,
`/returns/:id/resolve` → `apps/backend/monolith/src/server.ts`), mirroring `completeReturn`.

---

## Claim Processing with AI

### Image Classification Pipeline

```
Buyer uploads photo
    │
    ▼
AI Classification Service
    ├─ Damage detection (CV model)
    ├─ Expiry date reading (OCR)
    ├─ Item matching (identify product from image)
    └─ Confidence score

    ├─ Confidence > 90% → auto-refund + log to FSSAI dataset
    ├─ Confidence 60-90% → auto-suggest resolution, human approves
    └─ Confidence < 60% → route to manual inspection queue
```

**Benchmark:** Swiggy IVM + RQC handles 40K claims/day with 98.5% accuracy, reducing False Not Match from 23% to 17%.

### FSSAI Compliance Triggers

Any claim involving:
- Expired product → auto-generate FSSAI compliance report
- Contamination → trigger health advisory + regulator notification workflow
- Weight discrepancy > 10% → flag for weight audit at packing station

These triggers are non-negotiable regulatory requirements, not optional features.

---

## RTO Handling

### COD Risk Management

| Measure | Impact |
|---------|--------|
| Limit COD to AOV < ₹1,000 | Reduces RTO loss magnitude |
| Require buyer rating > 3.5 for COD | Filters high-RTO buyers |
| Rider delivery photo with AI audit | Proof of delivery for dispute resolution |
| Safe place preference captured pre-dispatch | Reduces failed delivery attempts |
| Prepaid discount (₹10 off) | Incentivizes prepaid, reduces COD RTO |

### RTO Cost Breakdown

| Cost Component | Amount |
|----------------|--------|
| Return transport (rider fee) | ₹15-25 |
| Inspection labor | ₹5-10 |
| Restocking overhead | ₹5-10 |
| Inventory loss (perishables) | ₹30-100 (item dependent) |
| **Total RTO cost per order** | **₹55-145** |

**Flipkart Minutes benchmark:** 82% COD loss reduction, 30% RTO decrease through dispatch optimization.

---

## Integration with Existing Services

| Service | Integration Point |
|---------|-------------------|
| Order Service | Return state machine transitions |
| Payment Service | Refund initiation (SAGA orchestration) |
| Inventory Service | Returned items → inspection → restock or dispose |
| Payout Service | Rider clawback for RTO (if rider at fault) |
| Notification Service | Return status updates to buyer |
| Analytics | Return rate tracking, FSSAI reporting |
| Support Service | Return request creation, claim management |

---

## Dashboard Metrics (admin-app)

| Metric | Target | Frequency |
|--------|--------|-----------|
| Return rate (% of delivered orders) | < 3% | Daily |
| Auto-refund rate | > 70% of claims | Daily |
| Average resolution time | < 4h | Daily |
| FSSAI reportable incidents | 0 | Monthly |
| RTO rate (prepaid) | < 1% | Weekly |
| RTO rate (COD) | < 5% | Weekly |
| Top return reasons | Tracked | Weekly |
| False rejection rate | < 5% | Monthly |

---

## Build Order

| Phase | Component | Notes |
|-------|-----------|-------|
| MVP | Return as `CANCELLED` + `REFUNDED` via existing state machine | No dedicated return flow; use existing order state transitions |
| MVP | Evidence upload field in support chat | Photo/video upload for claims |
| Phase 2 | Dedicated `RETURN_REQUESTED` state + return tracking | Full return state machine |
| Phase 2 | Return pickup flow (rider collects defective item) | Extend delivery-app |
| Phase 2 | Weight verification enforcement at pack station | Prevents underweight claims |
| Phase 3 | AI image classification pipeline | Auto-refund for >90% confidence |
| Phase 3 | FSSAI compliance auto-reporting | Regulatory requirement |
| Phase 4 | COD risk scoring + RTO prediction | ML model |

---

## References

- Swiggy Instamart IVM + RQC: Visual AI for claims (98.5% accuracy, 40K claims/day)
- Swiggy Blog: How Agentic AI enables customer support (2026)
- Blinkit/Zepto return/exchange for apparel/electronics (2026)
- Flipkart Minutes: 82% COD loss reduction, 30% RTO decrease (Shipsy data)
- FSSAI: 9 notices to Swiggy Instamart (Jul 2026)
- FSSAI Food Safety Management Plan requirements for returns handling
