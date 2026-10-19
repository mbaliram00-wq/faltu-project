# 02 — Competitor research

**Status:** Partial
**Date:** 2026-10-07
**Rule:** FACT / OBSERVATION / INFERENCE / RECOMMENDATION are separate. Inference is not fact.

Operator apps for Instacart Retailer, Instacart Shopper, Swiggy IM Retails, Blinkit store, and Zepto dark-store are **not public**. This session did not log into them. Marketing sites are rejected as operator evidence (brief, Agent B/C).

## Session sources

| ID | Source | Result | Class |
|---|---|---|---|
| S1 | `https://www.instacart.com/company/retailers` fetched 2026-10-07 | HTTP 404 | FACT: that URL is not evidence |
| S2 | `https://help.shopify.com/en/manual/sell-in-person/getting-started/shopify-pos-from-admin` fetched 2026-10-07 | Page lists POS setup, location management, POS UI extensions, required checkout info | FACT: Shopify documents locations as a setup concept. OBSERVATION: this is admin help, not a grocery pick floor |
| S3 | Faltu code: `apps/picker-mobile/src/lib/picking.ts`, `substitution.ts`, `strings.ts` | No barcode, aisle, shelf, bin, per-line picked flag, customer substitute preference | FACT |
| S4 | Faltu `packages/modules/order/src/state-machine.ts` | Transitions listed in doc 18 | FACT |

No Square, Lightspeed, Blinkit, Zepto, or Swiggy operator page was fetched successfully this session. Claims about their tap counts are **unsupported**. Do not score them.

## Normalized findings

### Faltu partner console

PRODUCT: Faltu dark-store-mobile / dark-store-web
SOURCE: S3, `apps/dark-store-mobile/App.tsx`, `apps/dark-store-web/src/main.ts`
FLOW: accept → (elsewhere) pick/pack → dispatch
OBSERVATION: Accept is one tap on `PAYMENT_CONFIRMED`. Pick/pack is another app. Stock adjust is +10/+50. No scan.
EVIDENCE: code cited in doc 01
WHY_IT_WORKS: server status is authoritative; client does not invent pick progress
WEAKNESS: manager and floor are split with no handoff UX; stock tools are toy increments
FALTU_OPPORTUNITY: keep truthfulness. Do not paint a scanner on data that has no barcode.
RECOMMENDATION: do not merge picker into partner until shelf/barcode exist or the product decision says partner stays a manager console
CONFIDENCE: high
CLASS: FACT + RECOMMENDATION

### Instacart

PRODUCT: Instacart Retailer / Shopper
SOURCE: S1
FLOW: not observed
OBSERVATION: none
EVIDENCE: 404
WHY_IT_WORKS: unknown
WEAKNESS: unknown
FALTU_OPPORTUNITY: none until a primary source exists (help center, recorded session, or staff interview)
RECOMMENDATION: reject any Instacart UI copy
CONFIDENCE: high that we did not observe it. Confidence in patterns: none
CLASS: FACT (absence of evidence)

### Swiggy Instamart / Blinkit / Zepto

PRODUCT: IM Retails / Blinkit partner / Zepto store ops
SOURCE: not fetched; private apps
FLOW: not observed
OBSERVATION: none this session
EVIDENCE: none
WHY_IT_WORKS: unknown
WEAKNESS: unknown
FALTU_OPPORTUNITY: Indian q-commerce speed is a **requirement** (10-minute promise already in Faltu city SLA), not a license to imitate an unseen UI
RECOMMENDATION: reject pattern adoption from these products until observed
CONFIDENCE: none
CLASS: unsupported. Not inference. Absence.

### Shopify POS

PRODUCT: Shopify POS
SOURCE: S2
FLOW: setup / locations
OBSERVATION: locations are a documented admin object before selling
EVIDENCE: help page section list
WHY_IT_WORKS: operator always has a location context
WEAKNESS: retail checkout, not dark-store pick. Not a visual target (brief).
FALTU_OPPORTUNITY: Faltu already binds store via JWT. Surface store **name** always (today header shows 8-char id).
RECOMMENDATION: show store name from `getStore`, not a switcher, until multi-store API exists
CONFIDENCE: medium
CLASS: FACT (docs) + RECOMMENDATION

### Square / Lightspeed

PRODUCT: Square, Lightspeed
SOURCE: not fetched this session
FLOW: not observed
OBSERVATION: none
EVIDENCE: none
RECOMMENDATION: do not score, do not copy
CONFIDENCE: none
CLASS: unsupported

## Industry patterns held as INFERENCE only

These are **not** competitor observations. Confidence low. Judge must not treat them as consensus.

INFERENCE: dark-store pick floors reduce taps by confirming a line in place (scan or big confirm), not by navigating a catalog.
INFERENCE: exception queues (unaccepted, short pick, rider waiting) beat sales charts during a rush.
INFERENCE: substitution without a customer preference field is a human decision, which Faltu picker already states.

RECOMMENDATION: use these only as hypotheses to test on Faltu's own floor, not as benchmark scores.
