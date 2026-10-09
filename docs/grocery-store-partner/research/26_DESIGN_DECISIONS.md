# 26 — Design decisions

**Status:** Historical

**Superseded 2026-10-07.** Manager-console lock and Model A are revoked. Provisional model is `FINAL_UX_DECISIONS.md`. Do not implement from this file.

Decisions a judge can stand on. None of these authorize code.

| ID | Decision | Evidence | Alternative rejected |
|---|---|---|---|
| D1 | This app stays a store-manager console | picker-mobile already owns pick/pack; partner has no shelf/barcode | Absorb floor OS into partner |
| D2 | Do not copy unobserved competitor UIs | doc 02 sources | Instacart/Blinkit layout |
| D3 | IA stays Home / Orders / Stock / Earnings / More | doc 16 | Role-adaptive, task-centric |
| D4 | No new order or store states in the client | state-machine.ts, Store.isOpen only | RIDER_ARRIVING, BUSY, PAUSED |
| D5 | No AI actions | no ops copilot; sub has no customer preference | Auto-sub, voice pick |
| D6 | No offline mutation queue | no idempotency | Optimistic accept |
| D7 | Show store name; no store switcher | JWT is the scope | Multi-store dropdown |
| D8 | Stock UI must not claim bin, expiry, or damaged | schema | Inventory OS screens |
| D9 | Display name is Faltu Grocery Store Partner | user request | Keep "Store partner-app" |
| D10 | Package path stays `partner-mobile` / `partner-web` | workspace imports | Rename the directory |
| D11 | ≤3 taps does not apply to scan/shelf/sub | data absent | Fake scanner |
| D12 | Exception-first Home stays | current Home already leads with action needed | Sales-first or AI-first home |

Home questions:

1. What needs attention? Unaccepted, SLA age, out/low stock. Have.
2. What is happening? Preparing / to dispatch counts. Have.
3. What should I do? Accept, or open Stock. Auto-assign if packed. Have.
4. How is the store performing? Today orders + revenue only. Do not pretend more.
5. How can I improve? Not answerable. No copilot. Empty is honest.

D9 waits on an explicit "apply rename only" approval. It is not part of a UI redesign.
