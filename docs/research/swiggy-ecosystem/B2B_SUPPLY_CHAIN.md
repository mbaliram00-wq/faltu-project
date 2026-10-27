# B2B Supply Chain (Swiggy Lynk) — Research Reference Only

**Status:** Implemented
**Out of Faltu scope.** Included only to mark the historical boundary of Swiggy's business model.

## Facts (verified)

- **LYNK Logistics** — FMCG retail distribution company, founded 2015. Proprietary tech platform serving FMCG brands to reach retail stores. Network > 100,000 retail stores across 8 major Indian cities *(D — Reuters Jul 13 2023 + trade press)*.
- Swiggy acquired Lynk Jul 2023 (~US$39M in stock deal) — entry into retail distribution segment alongside Instamart *(D)*.
- **2025: Udaan agreed to acquire Swiggy's Lynk business** at enterprise value ~₹500 crore via share-swap *(D — yourstory/LinkedIn molten statements; enterprise value not fully re-verified → treat amount as reported)*.

## Economics & lessons for Faltu (informational only)

- Fresh FMCG distribution is a **thin-margin, high-frequency replenishment business** running on beat-planning, credit/onboarding discipline, and invoice settlement — very different from the on-demand spine Faltu implements.
- Swiggy chose to divest the B2B arm and double-down on consumer quick-commerce. Track record: B2B distribution, hyperlocal courier shopping, professional services, creator storefronts, and 15-min food all failed their unit-economics gates at Swiggy. **Do not add these verticals to Faltu without a real mandate.**
- The only transferable bits: replenishment-request model (Faltu already has `supplier` module + `ReplenishmentRequest`/`InboundReceipt` Prisma models), and the lesson that dark-store inventory accuracy is a B2B-grade faithfulness problem even in consumer commerce.

## What Faltu keeps

- Food Delivery ✔, Grocery/Quick Commerce ✔.
- Dineout/Scenes/events, train food, membership family, B2B distribution, Genie/Minis/Pyng/SNACC historical patterns — **not implemented**; noted as research references only.
