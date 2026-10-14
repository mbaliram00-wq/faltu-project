# 17 — Edge cases

**Status:** Partial
**Date:** 2026-10-07

| Failure | What happened | What I can do | What next |
|---|---|---|---|
| No internet | Last read may be stale | Read. Mutations disabled | Reload on reconnect. No queue |
| Slow internet | Request in flight | Wait. One primary disabled | Timeout → error, not empty |
| Stale inventory | Count ≠ shelf | Record counted qty in a session | Someone else posts. Do not silent-fix |
| Duplicate scan | Same GTIN twice | Second scan increments only inside a count session | On a pick line, second scan does not confirm a second SKU |
| Wrong barcode | Lookup ≠ this line | Hard stop | Stay on the line |
| Damaged barcode | Camera fails | Search | Confirm name + pack before commit |
| Missing shelf item | Not there | Missing | Reservation effect or the button does not ship |
| Wrong quantity | Short or over | Edit qty, then confirm | Short without decision blocks pack |
| Product deleted | Line SKU gone | Exception | Manager. Picker does not browse catalog |
| Price changed | Delta vs order | Show delta | Substitute confirm if replacing |
| Item unavailable | — | Missing | Same as shelf miss |
| Substitute unavailable | Candidate 0 | Back | No auto next |
| Rider late | No field | Do not label it late | Age text only |
| Rider absent | No field | Packed stays packed | Dispatch in manager, not a guess |
| Order cancelled | Server CANCELLED | Stop the task | Lock released by server |
| Partial fulfill | Short lines | Pack blocked until decision | Manager exception |
| Duplicate order | Two ids | Treat as two locks | Do not merge in the client |
| No permission | 403 | Say not permitted | Do not hide as empty |
| Store paused by mistake | isOpen false | Open, confirm | Hours-closed is a different label |
| Session expired | 401 | Sign in | Drop the token |
| Server failure | 5xx | Retry load | Do not show empty as "no orders" |

Low battery: no special mode. Do not add animation. Primary CTA stays in thumb reach.
