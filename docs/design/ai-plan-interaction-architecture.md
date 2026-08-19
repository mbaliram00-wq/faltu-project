# AI Plan Interaction Architecture

**Last Updated:** 2026-08-19
**Status: Planned**

Design-only architecture for the AI shopping-assistant multi-turn flow in the "Smart (AI + loyalty)" card (`apps/buyer-web/src/main.ts` ~475-560, handler ~1197-1231). Backed by `POST /assistant/plan` (`packages/modules/shopping-assistant`). No code changed by this document.

## 1. Interaction Model — the Turn as Core Unit

The **turn** is the unit of conversation: one query + one plan response. The plan is a **proposal**; the cart is only touched by an explicit **apply** action. Generation and cart-commit are decoupled states — today the handler couples them (plan → `replaceCart` in the same `.then`), which is the root UX defect this design removes.

### State machine — composer + panel

```
                ┌─────────────────────────────────────────────┐
                │                                             │
                ▼                                             │
 ┌─────────┐  submit   ┌─────────────┐  lines>0, no abort     │
 │  IDLE   │──────────▶│ GENERATING  │───────────────────────▶┌─────────┐
 └─────────┘           └─────────────┘                        │ SUCCESS │
     ▲                    │        │  lines=0                 └────┬────┘
     │                    │        └───────────▶┌───────┐         │ Apply
     │                    │                     │ EMPTY │         ▼
     │                    │  abortedStage≠∅     └───────┘    ┌──────────┐
     │                    └───────────▶┌─────────┐            │ APPLYING │
     │                                 │ ABORTED │            └────┬─────┘
     │                                 └─────────┘                 │ ok
     │        network / 4xx / 5xx ┌───────┐                        ▼
     │                 ┌─────────▶│ ERROR │                  ┌─────────┐
     │                 │          └───────┘                  │ APPLIED │
     └─────────────────┴─────────────────────────────────────┴─────────┘
           regenerate / edit query                CART_INSUFFICIENT_STOCK
                                                                 │
                                                                 ▼
                                                           ┌───────────┐
                                                           │ APPLY_FAIL│
                                                           └───────────┘
```

Transitions:

| From | Event | To | Side effects |
|---|---|---|---|
| IDLE | submit (query+budget valid, store picked) | GENERATING | disable composer + apply; announce "Building plan…" |
| GENERATING | 200, `lines.length > 0`, no `abortedStage` | SUCCESS | render proposal lines; enable Apply; announce |
| GENERATING | 200, `lines.length === 0` | EMPTY | no cart change; announce guidance |
| GENERATING | 200, `abortedStage` set (lines may be ≥0) | ABORTED | render partial proposal + stage badge; Apply allowed on non-empty |
| GENERATING | network / HTTP error | ERROR | inline error + retry |
| SUCCESS / ABORTED | Apply pressed | APPLYING | disable Apply; announce "Applying…" |
| APPLYING | `replaceCart` ok | APPLIED | focus returns to composer; announce result |
| APPLYING | `CART_INSUFFICIENT_STOCK` | APPLY_FAIL | show shortfall; recovery options |
| any terminal | regenerate / edit query / change veg | IDLE→GENERATING | prior turn feeds next `priorLines` |

Rules: GENERATING and APPLYING are mutually exclusive and lock all submit/apply controls (no double-submit). EMPTY and ERROR never touch the cart. APPLIED clears the conversation buffer (see §4).

## 2. Cart Semantics — Replace vs Merge

### Today

- Turn 1: `POST /assistant/plan` (no prior) → `replaceCart(storeId, lines)` — plan **replaces** the entire cart.
- Turn N: sends `priorLines = aiPlan.lines` → server **merges** (new lines first, prior appended, dedupe by productId summing qty, stock-cap, trim from end to budget) → `replaceCart(storeId, merged.lines)`.

So the merge already happens at the **plan level** server-side; the cart write is replace-with-merged. Consequences:

- Server merge is cheap and free — good.
- Cart write is wholesale — any line the user added manually between turns (outside the AI flow) is silently dropped.
- Empty turn result (`lines: []`) skips `replaceCart` — cart keeps the *old* plan, status says "AI plan empty". Confusing: the panel shows the previous plan while the message reports emptiness of the new one.

### Policy — plan = working proposal, Apply = commit

Recommended, implementable with zero backend change:

1. **Turn 1**: `POST /assistant/plan` (no `priorLines`) → proposal. User presses **Apply** → `replaceCart(storeId, lines)`. Replace is correct for turn 1: nothing of the AI's to preserve; a curated basket overwriting a stale cart matches "this is your AI cart".
2. **Turn N**: `POST /assistant/plan` with `priorLines = current proposal lines` (+ `priorQuery`) → merged proposal. Apply → `replaceCart(storeId, merged.lines)` — full replace with the merged result.
3. **Generation is side-effect-free.** Repeated generate/edit never mutates the cart; only Apply does. User may regenerate freely before committing.

Rationale: replace-at-apply is atomic, idempotent, and the existing contract. Plan-level merge gives multi-turn continuity ("add snacks to last week's basket") without any new endpoint. Decoupling generation from commit removes the silent-overwrite and empty-result ambiguity.

### Delta-only alternative — CONTRACT-FORWARD

To preserve manual cart lines not part of the AI plan, apply only the delta via existing endpoints: client computes diff between proposal and live cart, then `addCartItem` / `setCartItemQuantity` / `removeCartItem` per line. Implementable today, but non-atomic (N calls), no rollback, and fragile when proposal lines are trimmed under budget. **Not recommended now.**

Do not feed `priorLines` from the live cart: server prices prior lines absent from this turn's candidates at ₹0, so budget-trim drops them first — silent, surprising. Keep `priorLines` = proposal lines only.

### New endpoint — CONTRACT-FORWARD (not built)

If atomic delta-apply is ever required: `POST /assistant/plan/apply` — body `{ storeId, lines }` (or a `mode: "replace" | "merge-delta"` flag on plan), response = updated cart. Server-side merge against live cart with stock validation in one transaction. No current route supports this; do not build until the delta case is product-validated.

## 3. Error Taxonomy

| Error | Detection | User-facing message | Recovery | Retry safe? |
|---|---|---|---|---|
| Empty result | 200, `lines: []`, no `abortedStage` | "No plan fits '{query}' under ₹{budget}. Try a broader request or a higher budget." | Edit query / raise budget / disable veg-only; regenerate | Yes — cart untouched, no side effects |
| Budget trim | `totalPaisa ≤ budgetPaisa` with dropped lines (server does not flag trim explicitly; infer when a requested item is absent or total sits at budget) | "Plan fits ₹{budget}; some items were dropped to stay within budget." | Apply as-is, raise budget, or rephrase | Yes — generate is side-effect-free |
| Stage timeout | `abortedStage` set (`plan`/`retrieve`/`judge`/`enforce`/`guardrail`/`select`/`merge`/`refine`/`total-budget`); LLM stages fell back deterministic, so result may be partial | "One AI step ({stage}) timed out — plan may be incomplete." | Retry once; inspect partial proposal and apply if acceptable | Yes after a short delay; total budget 5s server-side, per-route rate limits apply |
| Stock shortfall (preview) | Client-side: proposal line qty > product `available` from loaded catalog → "low stock" / "not in catalog" badge | Badge on the line, no message needed; tooltip "Only N left" | Apply anyway (may fail), or regenerate for a fresh stock snapshot | Yes |
| Cart apply conflict | `CART_INSUFFICIENT_STOCK` (AppError, `details.available` on line) | "Out of stock: {name} — only {N} left. Update the plan and apply again." | Regenerate (fresh stock), or drop the line, or `checkCartStock` first (`GET /cart/stock` exists) | Yes — retry is safe; conflict means stock changed since plan time, so a regenerate is the *correct* retry |
| Network / 5xx | fetch rejection / non-2xx without AppError | "Can't reach the server. Check your connection and try again." | Retry button; re-submit after reconnect | Yes, after backoff |
| Auth / session | 401/403 | "Session expired — sign in again." | Re-auth; store re-pick; regenerate | After re-auth |
| Guard errors | 400 `BAD_REQUEST` (query/budget missing) | "Enter a query and a budget." / "Pick a store first." | Fix composer fields | Yes |

Rule: **generate errors never touch the cart** — only APPLY_FAIL does. APPLY_FAIL must never leave the UI thinking the proposal is committed; revert to SUCCESS-with-warning state.

## 4. Turn Lifecycle & Persistence

### In-memory today (lost on reload)

- `aiPlan` — last proposal (`lines`, `totalPaisa`, `stages`, `abortedStage`)
- `lastPlanQuery` — prior query echo for the merge base
- `planTurn` — cosmetic turn counter

Reload breaks continuity: turn N+1 after refresh sends no `priorLines`, so the server treats it as a fresh turn-1 plan and the user's accumulated basket intent is lost.

### Recommend (don't build)

- **Persist (ephemeral, client-side):** proposal `lines`, `lastPlanQuery`, `planTurn` in `localStorage` under a TTL'd key (e.g. 30 min inactivity). Survives reload → turn N+1 merges correctly; cleared on APPLIED or explicit reset. This is the minimal multi-session-continuity step.
- **Persist (session tier, when session layer lands):** per CONTEXT.md §9, conversation context belongs in Redis `session:{userId}:assistant` (last 5 turns). The route currently hardcodes `userId: 'assistant'` and has no conversation id — wiring that is CONTRACT-FORWARD (add `conversationId` to the plan body; server loads prior turns itself instead of the client resending `priorLines`).
- **Never persist:** `stages`/`ms` timing, per-turn generation artifacts, planTurn (derive from persisted proposal history if ever needed). These are diagnostic, not conversation state.

## 5. Accessibility Structure

### Landmarks & headings

- Card section → `role="region"` + `aria-label="AI shopping assistant"` (or a real `h2` heading — currently a `<label>`, wrong role).
- Composer: visible `<label for="askQuery">` (placeholder is not a label); budget input keeps `aria-label="budget in paisa"`; veg toggle uses its existing label association.
- Proposal list → `aria-label="Proposed items"`; each line a list item (name × qty · price · badge) — badges must be text-safe and not the only signal (color-blind users): "low stock" reads as text already.

### aria-live regions

- **Generation status** (`aria-live="polite"`, `aria-atomic="true"`): "Building plan…" → "Plan ready: N items, ₹X" / "No plan fits your budget" / "One AI step timed out". Replaces reliance on the global single `status` line (`role="status"`) — panel-scoped live region, global status only for cart/payment events.
- **Apply result** (`aria-live="assertive"`): "Plan applied to cart" / "Out of stock: {name}".

### Keyboard path

```
composer (query → budget → veg toggle) → Generate
  → proposal list (focusable region, arrow/tab through lines)
    → Apply → [APPLIED] focus returns to Generate (next turn is one keystroke)
             → [APPLY_FAIL] focus moves to the failing line's badge/action
```

- GENERATING/APPLYING: Generate and Apply get `disabled` — no double submit, no focus loss; keep focus on the disabled control so the result is announced in place.
- After APPLIED, focus back to Generate, not into the cart — the conversation continues.
- Reduced motion: per UI_UX_SYSTEM §Motion — collapse to static state change, no shimmer loops.

## 6. Future Seams (Roadmap — one line each)

- **Streaming stage updates** — SSE/WS per-stage completion during GENERATING (CONTRACT-FORWARD: event channel or `/assistant/plan/stream`); stops the 5s silent wait.
- **Plan editing** — remove one line before apply: locally drop the line from the proposal (doable today, no backend change), or CONTRACT-FORWARD "exclude productIds" on plan.
- **Undo-apply** — client keeps the pre-apply cart snapshot and re-`replaceCart` on undo (implementable today; cart versioning would be CONTRACT-FORWARD).
- **Conversation persistence** — Redis `session:{userId}:assistant` tier + `conversationId` on the plan body (CONTRACT-FORWARD per §4).
- **Mobile parity** — `apps/buyer-mobile` already calls `assistantPlan`; apply the same state machine, proposal/apply split, and error taxonomy there.

## 7. Out of Scope

- Visual design / styling (design tokens live in `docs/UI_UX_SYSTEM.md`).
- Backend implementation of the assistant graph, merge semantics, or budgets.
- Any new endpoint described above (CONTRACT-FORWARD items) — not built by this design.