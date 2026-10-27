# 02 — Competitor research

**Status:** Partial
**Date:** 2026-10-07

Private operator UI is UNKNOWN. That is acceptable. It is not evidence.

Restaurant systems were not researched.

## Instacart

PRODUCT: Instacart Shopper App
SOURCE: https://docs.instacart.com/ fetched 2026-10-07
FLOW: order fulfill
OBSERVATION: public index names a Shopper App for store associates and shoppers. Guides are marked private.
EVIDENCE: page text. OAuth wall on partner-docs shopper_app.
WHY IT WORKS: unknown
WEAKNESS: unknown
FALTU OPPORTUNITY: none until a primary how-to exists
RECOMMENDATION: do not copy screens
CONFIDENCE: high that the flow was not observed
CLASS: FACT (name) + UNKNOWN (flow)

## Shopify

PRODUCT: Shopify admin + POS
SOURCE: https://help.shopify.com/en/manual/products/inventory and POS inventory articles, fetched 2026-10-07
FLOW: locations, counts, transfers, receive, staff roles
OBSERVATION: locations are required to track inventory. Adjustments are recorded. Stock counts exist. POS can scan or type qty to fulfill/receive a transfer. Counters on POS Pro submit; they do not post inventory directly. Staff roles hold granular permissions. A user can have multiple roles.
EVIDENCE: those help pages. Not a dark-store pick floor.
WHY IT WORKS: location is explicit. Count and post are different permissions. Audit on adjust.
WEAKNESS: retail checkout, not 10-minute pick. Needs internet for POS receive.
FALTU OPPORTUNITY: split count vs post. Record adjustments. Do not copy POS chrome.
RECOMMENDATION: adapt the permission split. Reject visual copy.
CONFIDENCE: medium
CLASS: FACT + RECOMMENDATION

## Square

PRODUCT: Square staff + Retail counts + catalog import
SOURCE: help 5822, 8249, 5153, fetched 2026-10-07
FLOW: permissions, full vs cycle count, CSV import
OBSERVATION: shared team passcode does not attribute activity. Team members see assigned locations. Full count sets uncounted stock to zero after approval. Cycle count leaves uncounted unchanged. Import is spreadsheet, location-scoped, SKU column required.
EVIDENCE: those articles.
WHY IT WORKS: attribution and location scope. Cycle count is safe at 10k SKUs. Full-count zero is not.
WEAKNESS: not a picker.
FALTU OPPORTUNITY: reject shared passcode. Reject full-count zero. Adapt cycle count and CSV for bulk identity, not silent qty replace.
RECOMMENDATION: adopt those three constraints
CONFIDENCE: medium
CLASS: FACT + RECOMMENDATION

## Lightspeed

PRODUCT: Lightspeed Retail POS inventory counts
SOURCE: https://retail-support.lightspeedhq.com/hc/en-us/articles/229129948-Performing-inventory-counts-in-Retail-POS fetched 2026-10-07. Older URL 404.
FLOW: count per location, scan mode, reconcile
OBSERVATION: reconcile is irreversible. Do not count reserved special-order stock. Scan mode increments qty.
EVIDENCE: that article.
WHY IT WORKS: reserved stock stays out of the count.
WEAKNESS: not pick/pack.
FALTU OPPORTUNITY: exclude SOFT/HARD from count edits.
RECOMMENDATION: adapt
CONFIDENCE: medium
CLASS: FACT

## GS1

PRODUCT: barcode standards
SOURCE: https://www.gs1.org/standards/barcodes fetched 2026-10-07 (tool retrieved; raw GET 403)
FLOW: identify product / batch / dates
OBSERVATION: UPC/EAN encode an identifier. DataBar can carry weight and dates.
EVIDENCE: that page. Not a staff UI.
WHY IT WORKS: one scan, one identity, if the catalog stores the GTIN.
WEAKNESS: torn barcodes still need a typed path.
FALTU OPPORTUNITY: GTIN on the variant. Camera backup. Search cannot one-tap a different SKU.
RECOMMENDATION: requirement, not a fake scanner
CONFIDENCE: medium
CLASS: FACT

## Blinkit, Zepto, Swiggy Instamart, BigBasket, DoorDash, Walmart, Amazon Fresh, Getir

PRODUCT: operator apps
SOURCE: not found this session. blinkit.com, swiggy.com, bigbasket.com returned 403 or no seller help. zeptonow.com no help extracted. Instacart retailers URL 404. Amazon operations news index had no associate procedure.
FLOW: UNKNOWN
OBSERVATION: none
EVIDENCE: none
WHY IT WORKS: unknown
WEAKNESS: unknown
FALTU OPPORTUNITY: none
RECOMMENDATION: do not score, do not copy
CONFIDENCE: high absence
CLASS: UNKNOWN

## Shopify AI reorder

The brief says Shopify exposes AI-assisted reorder suggestions. This session did not fetch a page that says that. Stocky (POS Pro) was documented as forecasting need and suggesting orders, and as being retired after 31 Aug 2026. CLASS: UNVERIFIED for "AI reorder". Do not treat the brief sentence as a fetched fact.
