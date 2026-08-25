# A/B Testing & Experimentation

**Last Updated:** 2026-08-19
**Status: Partial**

> Statistical core live in `@faltu/modules/experiments` (z-score signal, sample-size design, CUPED, z-test, SPRT, SRM, promote/hold gate, bucketing) + `/ai/experiments` routes. Experiment Service (assignment flow, :3030, PostgreSQL/Redis persistence) not built. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


Experimentation platform for product, growth, and operations teams to run controlled experiments across all 11 apps.
Integrated with the analytics pipeline and feature flag system.

---

## Architecture

```
Experiment Platform (docs/AB_TESTING.md)
        │
        ├── Experiment Service (new service, port :3030)
        │       ├── PostgreSQL (experiment definitions, cohorts, results)
        │       └── Redis (real-time assignment cache, 5min TTL)
        │
        ├── Feature Flag System (ARCHITECTURE.md#feature-flags)
        │       └── Redis feature_flags:{name}
        │
        ├── Analytics Pipeline (ANALYTICS_INSTRUMENTATION.md)
        │       └── ScyllaDB (event store for analysis)
        │
        └── Agentic Experimentation Pipeline (ARCHITECTURE.md#agentic-experimentation-pipeline)
                └── 7-agent autonomous loop (Signal → Hypothesis → Design → Integrity → Results → Decision → Content)
```

### Assignment Flow

```
1. App requests experiment variant
   GET /v1/experiments/assign?exp_id=<id>&user_id=<hash>

2. Experiment Service checks:
   a. Is experiment active? (feature_flag in Redis)
   b. Is user in targeting criteria? (city, tier, platform, etc.)
   c. Is user in exclusion list? (internal accounts, known bots)
   d. Assign using deterministic hash: SHA256(exp_id + user_id) % 100

3. Returns:
   {
     "variant": "control" | "treatment_a" | "treatment_b",
     "config": { "button_color": "#00B386", "title": "Place Order" },
     "ttl_seconds": 3600  // Cache assignment for 1 hour
   }

4. App applies variant config + tracks all relevant events with experiment_id
```

---

## Experiment Lifecycle

### 1. Design Phase

- Define hypothesis with clear success metrics
- Choose primary metric (e.g., conversion rate, AOV, pick time)
- Choose guardrail metrics (e.g., refund rate, CSAT, crash rate)
- Set minimum detectable effect (MDE): default 10% relative lift
- Set significance level: α = 0.05, statistical power β = 0.20
- Compute sample size: CUPED-adjusted to reduce variance by 30%+

### 2. Configuration

```json
{
  "id": "exp_20260718_cart_redesign",
  "name": "Cart Redesign — Simplified Layout",
  "owner": "product@faltu.app",
  "status": "running",
  "variants": [
    { "name": "control", "traffic_percent": 50 },
    { "name": "treatment", "traffic_percent": 50 }
  ],
  "targeting": {
    "cities": ["gurgaon", "bangalore", "mumbai"],
    "platforms": ["ios", "android"],
    "user_tier": ["all"],
    "app_versions": ">=1.2.0",
    "cohort_percent": 100
  },
  "metrics": {
    "primary": "cart:checkout_started",
    "secondary": ["order:placed", "cart:item_removed", "order:payment_failed"],
    "guardrails": ["app:crash", "support:ticket_created"],
    "minimum_detectable_effect_percent": 10,
    "confidence_level": 0.95
  },
  "schedule": {
    "start": "2026-07-20T00:00:00Z",
    "end": "2026-08-03T00:00:00Z",
    "ramp_up": {
      "1h": 1,
      "24h": 10,
      "48h": 50
    }
  }
}
```

### 3. Ramp-Up Schedule

| Phase  | Traffic | Duration                               | Gate                                   |
| ------ | ------- | -------------------------------------- | -------------------------------------- |
| Canary | 1%      | 1 hour                                 | No metric degradation > 2σ             |
| Ring A | 10%     | 4 hours                                | Primary metric directionally positive  |
| Ring B | 25%     | 8 hours                                | Guardrail metrics green                |
| Ring C | 50%     | 12 hours                               | SRM check passes (chi-square p > 0.01) |
| Full   | 100%    | Until statistical significance reached | Both p < α AND business lift > MDE/2   |

### 4. Monitoring (Real-Time)

| Check                       | Threshold                          | Action                                             |
| --------------------------- | ---------------------------------- | -------------------------------------------------- |
| Sample ratio mismatch (SRM) | Chi-square p < 0.01                | Auto-pause experiment. Investigate assignment bug. |
| Novelty effect              | First 7 days of data excluded      | Exclude from analysis automatically                |
| Guardrail breach            | Any guardrail metric degrades > 2σ | Alert experiment owner within 5 min                |
| Primary metric              | Directionally negative for 48h     | Recommend early stopping                           |
| Early stopping (SPRT)       | Sequential test crosses boundary   | Auto-declare winner/loser                          |

### 5. Analysis & Decision

| Outcome          | Criteria                                                             | Action                                                                           |
| ---------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Win**          | p < α AND lift > MDE/2 AND all guardrails green                      | Full rollout via feature flag. Archive experiment.                               |
| **Lose**         | p < α AND negative lift                                              | Revert feature flag to control. Archive with learning.                           |
| **Inconclusive** | p ≥ α                                                                | Option A: extend duration (max 2× original). Option B: declare null and archive. |
| **Harmful**      | Guardrail breach OR significant negative impact on secondary metrics | Immediate pause and revert.                                                      |

### 6. Post-Experiment

- Auto-generated report: hypothesis, results, statistical summary, cohort analysis
- Learning signal published to agentic pipeline
- Feature flag cleaned up (old code path removed after 7 days stable)
- Experiment archived in PostgreSQL for meta-analysis

---

## Statistical Engine

### Methodology

| Component          | Choice                     | Detail                                                                                  |
| ------------------ | -------------------------- | --------------------------------------------------------------------------------------- |
| Hypothesis test    | Two-tailed                 | Default for all experiments                                                             |
| Significance       | Sequential (SPRT)          | Early stopping without inflating false positive rate. α = 0.05, β = 0.20.               |
| Variance reduction | CUPED                      | Control variate adjustment using pre-experiment metric. Target: 30% variance reduction. |
| Multiple testing   | Benjamini-Hochberg         | FDR control for secondary metrics                                                       |
| Segmentation       | Automatic                  | Subgroup analysis by city, platform, user tier, acquisition channel                     |
| SRM detection      | Chi-square goodness-of-fit | Auto-pause on p < 0.01                                                                  |

### Sample Size Estimation

```
N = (Z_α/2 + Z_β)² × 2 × σ² / δ²

Where:
  Z_α/2 = 1.96 (for α = 0.05)
  Z_β = 0.84 (for β = 0.20, power = 80%)
  σ = standard deviation of metric
  δ = minimum detectable effect

CUPED-adjusted N' = N × (1 - ρ²)
  Where ρ = correlation between pre/post metric
```

---

## Experiment Types

| Type                   | Description                        | Duration  | Example                                            |
| ---------------------- | ---------------------------------- | --------- | -------------------------------------------------- |
| **A/B**                | Two variants (control + treatment) | 1-2 weeks | Button color, copy change                          |
| **A/B/n**              | Multiple variants                  | 2-4 weeks | 3 pricing models, 5 search ranking algorithms      |
| **Feature flag**       | Graduated rollout of new feature   | Days      | New payment flow, redesigned checkout              |
| **Multi-armed bandit** | Dynamic traffic allocation         | Ongoing   | Ad creative optimization, recommendation algorithm |
| **Agentic experiment** | Auto-generated by 7-agent pipeline | Hours     | Promo campaign A/B, push notification copy         |

---

## Experiment Registry

| ID       | Name                            | Status       | Owner    | Primary Metric     | Lift    | Started    |
| -------- | ------------------------------- | ------------ | -------- | ------------------ | ------- | ---------- |
| `exp_01` | Checkout Button Color           | completed    | product  | checkout_started   | +3.2%*  | 2026-07-10 |
| `exp_02` | Search Ranking v2               | running      | search   | product_viewed     | pending | 2026-07-15 |
| `exp_03` | Free Delivery Threshold         | running      | growth   | order_placed       | pending | 2026-07-16 |
| `exp_04` | Rider Bonus Structure           | completed    | ops      | offer_accepted     | +8.1%** | 2026-07-08 |
| `exp_05` | Push Notification Copy          | paused (SRM) | growth   | app:launched       | n/a     | 2026-07-12 |
| `exp_06` | Passkey Enrollment Interstitial | running      | identity | passkey:registered | pending | 2026-07-18 |
| `exp_ui_upgrade_v1` | UI Upgradation v1 | planned | product | cart:checkout_started | pending | 2026-08-24 |

\* p = 0.03, \*\* p = 0.008

---

## Passkey Enrollment Experiment

The passkey enrollment interstitial is A/B tested to maximize adoption while minimizing user friction:

```json
{
  "id": "exp_20260718_passkey_enrollment",
  "name": "Passkey Enrollment Interstitial",
  "owner": "identity@faltu.app",
  "status": "running",
  "variants": [
    {
      "name": "control",
      "traffic_percent": 50,
      "config": { "interstitial_type": "banner", "show_on_login": true, "max_impressions": 3 }
    },
    {
      "name": "treatment_a",
      "traffic_percent": 25,
      "config": { "interstitial_type": "modal", "show_on_login": true, "max_impressions": 1 }
    },
    {
      "name": "treatment_b",
      "traffic_percent": 25,
      "config": { "interstitial_type": "modal_delayed", "show_after_orders": 3, "max_impressions": 1 }
    }
  ],
  "metrics": {
    "primary": "passkey:registered",
    "secondary": ["passkey:enrollment_dismissed", "order:placed", "auth:login_completed"],
    "guardrails": ["auth:login_failed", "app:crash"],
    "minimum_detectable_effect_percent": 15,
    "confidence_level": 0.95
  }
}
```

| Variant         | Description                          | Rationale                                                                          |
| --------------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| **control**     | Banner after login (current default) | Baseline — lightweight, dismissable, re-shows up to 3x                             |
| **treatment_a** | Full modal after login               | Higher visibility but more intrusive — tests if friction is worth conversion       |
| **treatment_b** | Modal after 3rd order                | Delayed until user has experienced value — tests if committed users convert better |

---

## Implementation Per App

| App                    | Experiment Hooks                             | Example Experiments                                                     |
| ---------------------- | -------------------------------------------- | ----------------------------------------------------------------------- |
| buyer-app              | `useExperiment('exp_id')` → variant + config | Cart redesign, search ranking, promo placement, passkey enrollment flow, UI upgradation v1 |
| delivery-app           | `useExperiment('exp_id')`                    | Bonus structure, offer card design, navigation ETA display              |
| picker-packer-app      | `useExperiment('exp_id')`                    | Picklist layout, barcode scanner UX, batch size                         |
| kitchen-app            | `useExperiment('exp_id')`                    | Station layout, prep timer display, voice command UX                    |
| support-agent-app      | `useExperiment('exp_id')`                    | Agent copilot suggestions, ticket queue sort, refund flow               |
| manager-app            | `useExperiment('exp_id')`                    | Dashboard layout, alert severity thresholds                             |
| admin-app              | `useExperiment('exp_id')`                    | Fleet map display, fraud review UI                                      |
| partner-app | `useExperiment('exp_id')`                    | Menu management flow, promo campaign builder                            |
| dark-store-app         | —                          | Archived — see picker-packer-app and kitchen-app                        |

---

## Rules & Governance

1. **No experiment without a hypothesis** — every experiment must have a documented hypothesis, primary metric, and
   guardrails before launch
2. **No changing metrics mid-experiment** — primary metric must be registered before experiment starts
3. **No peeking** — running statistical tests before scheduled end inflates false positive rate. Use SPRT for valid
   early stopping.
4. **Internal accounts excluded** — all @faltu.app emails automatically excluded from experiments
5. **Novelty window enforced** — first 7 days of any experiment excluded from analysis
6. **SRM check mandatory** — experiment auto-pauses if chi-square p < 0.01
7. **Post-experiment cleanup** — winning variant stays, losing variant removed, feature flag cleaned up within 7 days
