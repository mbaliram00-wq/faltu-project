# Food delivery and Grocery at Faltu

**Status:** Partial

**Last Updated:** 2026-12-30

Faltu serves two needs in Bihar. A buyer ordering **sattu paratha** chooses a restaurant and how the kitchen should prepare it. A buyer ordering **500 g of sattu** chooses a particular pack and quantity from a nearby store. These examples illustrate the distinction without implying local availability.

Both journeys start with a delivery address and share tracking, delivery proof and support. The main differences come before pickup. A kitchen decides whether it can prepare a meal. A grocery store needs enough units of each pack to fill the basket.

| Decision | Food delivery | Grocery / quick commerce |
|---|---|---|
| What does the buyer choose? | An outlet, dish and applicable extras | A store, product, pack size and number of packs |
| What must be available? | The restaurant must be taking orders and the kitchen must still offer the dish | The store must serve the address and have enough units of that exact pack |
| Who gets it ready? | The partner accepts or declines, then the kitchen prepares and packs | The order advances automatically to store acceptance, then a picker claims the work and staff pack it |
| What should the buyer learn about a problem? | Whether the outlet paused orders, a dish sold out, the kitchen declined or preparation is delayed | Which pack is short, by how much, whether a replacement was made and how the bill is affected |

The table describes the intended service. See [local checkout findings](#local-checkout-findings) for tested behavior, the [PRD](PRD.md#4-buyer-journeys) for requirements and the [order diagram](ARCHITECTURE.md#81-order-lifecycle) for the shared lifecycle.

## What Swiggy publishes

Swiggy describes restaurants preparing food and merchants fulfilling Instamart orders through dark stores. Delivery partners carry both to the customer. [Swiggy business overview](https://www.swiggy.com/corporate/our-business/).

| Public evidence reviewed on 2026-12-29 | Application to Faltu |
|---|---|
| **Food discovery and tracking.** Swiggy describes searching by dish or restaurant and distinguishing restaurant approval, preparation and delivery. [Buyer guide, 2024-03-16](https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/) | Keep the outlet visible when opening a dish. Give waiting for acceptance, cooking and rider pickup distinct messages. |
| **Food cart.** Swiggy's developer interface describes a single restaurant per cart and add-ons that can depend on a variant. [Food cart reference](https://mcp.swiggy.com/builders/docs/reference/food/update_food_cart/) | Explain a basket replacement before clearing it. Show exactly which extras belong to each dish. |
| **Grocery cart.** Instamart identifies the selected pack separately and can report removed items or quantity limits. Its guide covers repeat purchases and cases where a live ETA is unavailable. [Cart reference](https://mcp.swiggy.com/builders/docs/reference/instamart/update_cart/) and [grocery journey](https://mcp.swiggy.com/builders/docs/build/recipes/order-groceries/) | Recheck a repeat purchase against today's store and pack. Show any quantity change before the buyer commits. Keep order status usable without a live ETA. |
| **Grocery operations.** Swiggy describes rack guidance, scanning, bag staging and checking the delivery partner against the order at seller-run stores. [Picker account, 2023-03-25](https://blog.swiggy.com/notions-of-food/pick-pack-and-deliver-how-women-are-playing-an-essential-role-in-ensuring-your-instamart-orders-reach-you-quickly/) | Check the product, quantity and handoff separately. Keep a shortage visible through packing and support. |
| **Delivery time.** Swiggy's Bolt launch limited the offer to selected quick-preparation dishes and a short radius. [Launch announcement, 2024-10-05](https://www.swiggy.com/corporate/press-release/swiggy-launches-bolt-delivering-your-favorite-food-in-just-10-minutes/) | Base estimates on local coverage, actual preparation or picking time, rider supply and travel. A ten-minute target cannot justify a blanket promise or pressure on riders. |

These are dated public descriptions. The developer references describe that interface only. Swiggy's private stock, dispatch and refund rules remain unknown. Faltu has its own [application portfolio](APP_PORTFOLIO.md) and operating constraints.

## How Faltu handles an order

### Address, basket and checkout

1. **Confirm the destination.** [Buyer Home](../apps/buyer-mobile/src/screens/HomeScreen.tsx) separates restaurants from grocery stores using the persisted [`Store.cuisine`](../packages/db/prisma/schema.prisma) marker. A non-empty cuisine identifies a restaurant. Grocery stores normally have a null cuisine. With store-level coverage, Home filters its store lists by eligible outlet IDs. City coverage alone cannot establish that a specific outlet delivers. See [serviceability](SERVICEABILITY.md).
2. **Keep one outlet per cart.** An add from a different outlet to a non-empty cart returns `CART_STORE_MISMATCH`. The [mobile conflict dialog](../apps/buyer-mobile/src/hooks/useCartConflict.ts) offers to clear and add. Clearing and adding are separate requests, so a failed second request needs recovery. Switching the Home tab does not combine orders.
3. **Review the bill.** [Cart](../packages/modules/cart/src/service.ts) prepares a buyer-bound, 120-second quote through `POST /cart/quote`. Prices, active add-ons, fees, discounts and tips use integer paisa. A quote creates no order or hard reservation. The production path requires a pin and checks the cart's store, city, range and opening conditions. These checks do not measure spare kitchen, picker or rider capacity.
4. **Place once.** [Checkout](../packages/modules/cart/src/routes.ts) requires the reviewed `quoteId` on `POST /cart/checkout`. A changed or expired quote requires another review. If the response is lost, retry the same intent and recover the existing order. The [monolith](../apps/backend/monolith/src/server.ts) supports cash on delivery (COD) for new production orders. The experimental online provider is restricted to non-production. For COD, `PAYMENT_CONFIRMED` lets fulfilment start while the cash is still due.

### Food delivery

- [Food Home](apps/buyer-mobile/FOOD_HOME.md) leads to the [restaurant menu](apps/buyer-mobile/RESTAURANT_DETAILS.md). The outlet controls intake. Hiding a dish changes catalogue visibility through `Product.listed`. The [order pricing code](../packages/modules/order/src/repository.ts) looks up active add-on prices for the store and dish.
- Cart additions, replacements, reorders, quotes and placement check that the outlet still lists each requested dish. A listed dish has no grocery stock cap. The cart returns `available: null` and `ok: true` for it. A withdrawn dish causes HTTP 409 `PRODUCT_NOT_AVAILABLE` during basket validation. The buyer can remove it without losing the other items. Order creation locks the listed dishes through insertion.
- The [cart](../packages/modules/cart/src/store.ts) merges repeated additions by product ID. If a buyer adds one paratha with an extra and one without, both can inherit the first selection. The [requirement](PRD.md#42-restaurant-food-delivery) is to keep the two servings distinct.
- [Order](../packages/modules/order/src/service.ts) waits at `PAYMENT_CONFIRMED` for the restaurant. The partner can accept with a preparation estimate or decline. An item-related refusal can unlist the affected dishes. Accepted orders use `PICKING` for kitchen preparation and `PACKED` for food ready. The [order stock hooks](../apps/backend/monolith/src/fulfilment.ts) skip grocery inventory operations for restaurants. The kitchen gets no grocery picklist.
- A buyer cancellation from acceptance through packing, including `PACKED`, goes to the merchant for a decision. A pending request leaves the order active. Check the [cancellation routes](../packages/modules/order/src/routes.ts) before promising a cancellation or refund.

### Grocery

- [Grocery Home](apps/buyer-mobile/GROCERY_HOME.md) leads to [pack selection](apps/buyer-mobile/PRODUCT_DETAILS.md). Two sizes can share a `variantGroupId` while each has its own `productId`, price and stock. A pack of a different size is a different purchase.
- [Inventory](../packages/modules/inventory/src/service.ts) uses PostgreSQL `StockSlot` rows. A grocery cart can hold units temporarily as `SOFT`. For example, one pack on hold for this buyer plus two shared packs lets this buyer request three. Other buyers can request only the two shared packs. Checkout moves the buyer's live holds and any remaining units needed from `AVAILABLE` to `HARD` in one transaction. Cancellation releases reserved units and delivery consumes them.
- The default hold lasts 60 seconds. A 120-second quote can outlive it, so the server rechecks availability at placement. A retry of the same live checkout can recover an existing reservation after the original claim becomes stale. Expired or changed intents still require review.
- After payment confirmation, [Order](../packages/modules/order/src/service.ts) auto-accepts the grocery order and creates its picklist. The assigned [picker](../apps/picker-mobile/src/hooks/usePicker.ts) records picked quantities and reasons for shortages. During `PICKING`, a replacement must be in the same category and cost at most 1.3 times the original product price. The order total stays unchanged. Picker confirmation and a buyer notification do **not** establish prior buyer consent or a partial refund.
- At `PACKED` the buyer cancellation route refuses the request with `CANCEL_AFTER_PACK`. A missing, wrong or damaged pack needs an order-linked support review. Keep the original and replacement items, actual quantity and financial resolution distinct.

### Handoff, tracking and help

For both services, the [order status reaction](../apps/backend/monolith/src/order-reactions.ts) attempts dispatch at `PACKED`. **The automatic offer path has no production rider candidates.** The [monolith](../apps/backend/monolith/src/server.ts) excludes demo riders in production and supplies an empty pool to [dispatch](../packages/modules/dispatch/src/service.ts). This leaves a packed order awaiting assignment. A successful demo delivery gives no evidence of local rider coverage.

Show a rider only after assignment. The assigned rider records pickup and transit. Pickup verification depends on configuration. [Delivery proof](../packages/modules/order/src/routes.ts) gates completion, and [cash collection](../packages/modules/order/src/cod.ts) has a separate record.

[Buyer tracking](../apps/buyer-mobile/src/screens/OrderTrackingScreen.tsx) refreshes the timeline. Use the last confirmed state when updates fail. On a failed delivery, follow the permitted retry or return path in the [canonical order graph](../packages/modules/order/src/state-machine.ts). For support, distinguish the order decision from the [payment or refund outcome](modules/payment.md). A return request, cancellation or provider acknowledgement alone cannot prove that money reached the buyer.

## Local checkout findings

The original investigation on 2026-12-29 used synthetic fixtures and disposable PostgreSQL and Redis on a checkout based on `7aae4a6c1b6a`. The regression tests below were also run on the updated branch based on `d25522d8603d`. Both seeded carts returned the quoted total, rejected a cross-store add with HTTP 409 and replayed the same quote to the same order. Food stopped at `PAYMENT_CONFIRMED` and Grocery reached `STORE_ACCEPTED`.

| Scenario | Original result on 2026-12-29 | Local regression result after the fix |
|---|---|---|
| Order a listed dish without stock rows. | Add returned HTTP 409. [Seeded restaurant stock](../packages/db/prisma/seed.ts) masked the problem. | Add, increase, quote and COD checkout succeeded. No stock rows were created. |
| Withdraw a dish already in a basket. | Quote and checkout succeeded for the hidden dish. | Add, quote and placement with an earlier quote returned HTTP 409. The basket remained intact. A second test withdrew a dish between pricing and insertion and verified that no order was written. |
| Two buyers request the last grocery unit. | A buyer's own hold made their quote fail with HTTP 409. | Only one buyer secured the unit. Their basket survived trimming and replay yielded one order with one reserved unit. |

The [cart integration suite](../apps/backend/monolith/src/cart-availability.integration.test.ts) exercises the HTTP routes and injects failures at the stock and order boundaries. It uses synthetic outlets in a 24-hour test city and checks that a closed kitchen still refuses a cart addition. The [inventory suite](../packages/modules/inventory/src/inventory.integration.test.ts) covers mixed reservations and rollback.

[Journeys J1 and J2](../apps/backend/monolith/src/journeys.integration.test.ts) start at direct order creation and cover delivery. The [disposable demo seed](../packages/db/prisma/seed.ts) sets 24-hour coverage for the test city so these tests can also run overnight. Real stores retain their configured hours. See the [test catalogue](TEST_CATALOG.md) and [published API](API.md).

The [July 2026 proposal](archive/ecosystem-services-2026-07-24.md) is retained for historical references to service ports. Both buyer services run through the same Express modular monolith.
