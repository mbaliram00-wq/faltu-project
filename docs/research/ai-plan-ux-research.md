# AI Plan Flow UX Research — buyer-web "Smart (AI + loyalty)" Card

**Last Updated:** 2026-08-19
**Status: Planned**

---

## Context

**Target:** multi-turn AI shopping-assistant plan flow in `apps/buyer-web/src/main.ts` — "Smart (AI + loyalty)" card (L487–536), handler (L1197–1231). Query input + budget paisa input (default `50000`) + "veg only" checkbox + "AI plan" button; response panel with turn counter, per-line items + stock badges, stage timeline; plan auto-applied to cart via `replaceCart` (whole-cart replacement, api-client L996 / wire L2606 `PUT /cart`).

**Prototype vs real** (per `docs/IMPLEMENTATION_STATUS.md` L70): shopping assistant is a **prototype** — `packages/modules/shopping-assistant`, "7-stage graph defaults to heuristics" (code, `src/index.ts` L2, says **8-stage**; docs drift, code wins). LLM stages are injectable seams (`ai-gateway`) with **deterministic fallbacks** so the graph always works. Card is gated behind `ENABLE_PROTOTYPES=true` (main.ts L482, L484–536). Frontend state (`aiPlan`, `planTurn`) is in-memory only — lost on reload. No real PSP/LLM in the demo path; seeded demo catalog (Toned Milk 1L ₹125, Amul Cheese ₹50).

**Flow (as implemented):** click "AI plan" → validate (query + budget > 0, store picked) → `assistantPlan(query, budget, vegOnly, prior?)` → **if lines > 0, `replaceCart` fires immediately** (L1217–1219) → panel + status render. There is **no generate→review→apply separation**: one click generates AND wipes the cart.

**Backend facts:** per-stage budgets `plan 1s / retrieve 500ms / judge 2s / total 5s` (`DEFAULT_BUDGETS`, index.ts L69); per-stage timeout → `timedOut` + `abortedStage`; fallbacks: plan→category heuristic from query keywords (L122–128), judge→pass-through, refine→pass-through. Veg filter deterministic (`veg !== false`, L147). Multi-turn merge (L165–181): **new lines first, prior lines appended; prior products absent this turn keep their quantity** — follow-up turns merge, they don't replace.

---

## Heuristic Evaluation (Nielsen 10)

Scale: **Pass** / **Partial** / **Fail**. Severity 0–4 (0 = cosmetic, 4 = blocker/data loss).

| # | Heuristic | Verdict | Evidence (main.ts unless noted) | Sev |
|---|-----------|---------|---------------------------------|-----|
| 1 | Visibility of system status | Partial | Status line + panel exist, but **no loading state on "AI plan"**: button never disabled/`aria-busy` during the request (L1197–1231) — `buttonLoadingState` (S1.14, `@faltu/utils/ui`) exists but unused. Double-click = two parallel `replaceCart`s, turn counter +2. | 2 |
| 2 | Match system ↔ real world | Partial | Natural-language placeholder good (L489). **Budget input has no visible label** — bare number, `aria-label="budget paisa"` only (L491); user types "500" expecting ₹500 → 500 paisa = ₹5. Panel shows ₹ but input is paisa — unit mismatch inside one card. | 3 |
| 3 | User control & freedom | **Fail** | Generate = apply. `replaceCart` (L1218) wipes existing cart **silently, no confirm, no undo** (L1217–1219). Plan auto-applied before user reads it. No "generate only" mode, no revert. | **4** |
| 4 | Consistency & standards | Partial | Uses `.badge/.plain/.muted/.ghost` + `--color-danger` tokens (L508, L515) — consistent. But ₹ (panel) vs paisa (input) units conflict; stage timeline (L520) leaks dev telemetry ("plan 123ms → retrieve 456ms") into user UI. | 2 |
| 5 | Error prevention | Partial | Client guards good: "Enter a query and budget" (L1201–1204), "Pick a store first" (L1205–1208). But veg-only gives **false confidence** — no feedback on how enforcement changed the plan; empty plan from over-filtering unexplained; no budget-overrun guard surfaced. | 3 |
| 6 | Recognition rather than recall | Partial | Prior plan stays visible in panel (L499–522) + turn counter helps. But multi-turn merge is invisible: user must recall what the prior plan contained to predict what a follow-up returns. | 2 |
| 7 | Flexibility & efficiency | Partial | Multi-turn refinement = accelerator for repeat users; no shortcuts for novices. Acceptable at prototype stage. | 1 |
| 8 | Aesthetic & minimalist design | Partial | One dense block mixes user content (lines, prices) with debug data (per-stage ms, L520). "stage N timed out" badge (L508) is developer vocabulary. | 1 |
| 9 | Help users recognize/diagnose/recover from errors | **Fail** | Errors → raw `setStatus(String(e))` (L1230). Timeout: plan **still applied** with cryptic "stage 3 timed out" — user gets a partial plan and no explanation of what failed or what to do. Empty plan → bare "AI plan empty" (L1227), no reason, no suggestion. No recovery path for a wiped cart. | 3 |
| 10 | Help & documentation | **Fail** | No help anywhere: budget unit, veg-only semantics, cart-replacement behavior, multi-turn merge all unexplained. Placeholder (L489) is the only guidance. | 2 |

**Verdict summary:** 2 fail (control/freedom, error recovery), 0 pass outright — worst-in-class issues are **#3 (auto-apply data loss, sev 4)** and **#2 (budget unit, sev 3)**.

---

## Persona Walkthroughs

### P1 — Priya, price-sensitive family shopper (32, two kids, budget-driven)

Walks: generate → review → apply → adjust.

| Step | Action | Psychological reaction | Friction |
|------|--------|------------------------|----------|
| 1 | Types "milk, eggs, paneer and sabzi for the week" | Confident — natural phrasing works | None |
| 2 | Sees budget box prefilled `50000` | "Is that ₹500? ₹50,000? What unit?" | **No visible unit** (L491) |
| 3 | Ticks veg only, clicks AI plan | Expects "thinking…" indicator | No loading state; clicks again from impatience |
| 4 | Plan appears + status "AI plan applied: 6 lines · ₹467.50" | Shock: "Applied? It's already in my cart? I didn't say yes!" | **Auto-apply** (L1217–1219); her 2 existing cart items silently gone |
| 5 | Reviews lines | Relief items look right; confusion: paneer shows "in stock" but she wanted a specific brand | No brand/pack-size detail in lines |
| 6 | Total ₹467.50 > her ₹450 target | "How do I trim this?" | No per-line edit/remove in panel; no budget meter vs remaining |
| 7 | Re-runs with budget 40000 (meant ₹400) | Plan changes unpredictably — prior lines merge in, quantities shift | **Multi-turn merge surprise** (index.ts L165–181) |
| 8 | Reloads page to start over | Everything gone — turn counter back to 1 | In-memory state, no persistence |

**Pain points:** unit ambiguity, auto-apply, no per-line plan editing, merge opacity, reload loss.

### P2 — Arjun, busy professional (29, speed-first, single)

| Step | Action | Reaction | Friction |
|------|--------|----------|----------|
| 1 | Types "protein shake, eggs, bananas" | Wants one-shot | — |
| 2 | Clicks AI plan, no spinner | Waits 4–5s (5s total budget) with zero feedback; double-clicks | No progress/loading; 5s budget is long without feedback |
| 3 | Stage timeout: "AI plan applied: 2 lines · ₹320 (stage 3 timed out)" | "2 lines? I asked for 3. What does 'stage 3' mean?" | Partial plan applied; cryptic badge (L508, L1226) |
| 4 | Notices cart now has 2 items where 4 were before | Anger: "Where did my other items go?" | **Silent cart wipe**; no undo |
| 5 | Tries follow-up "also add butter" | Butter appended — but eggs qty changed from 12 to 6 | Merge changed existing line quantities invisibly |
| 6 | Time-box exceeded, abandons | Never returns to flow | High time cost for a 3-item ask |

**Pain points:** no progress feedback, partial-applied-on-timeout, data loss, merge mutation.

### P3 — Demo/curious user (evaluator, stakeholder, or prototype-tester)

| Step | Action | Reaction | Friction |
|------|--------|----------|----------|
| 1 | Sees "Smart (AI + loyalty)" card among gourmet/membership/pharmacy | Curious what's "AI" vs real | Card mixes 4 unrelated features (L487–536) |
| 2 | Types "everything for the week", leaves budget 50000 | Expects wow | Deterministic heuristic fallback (no LLM in demo) → mediocre plan |
| 3 | Sees "not in catalog" badges (L515) | "Why did the AI suggest things you don't sell?" | Fallback keyword matching vs catalog mismatch surfaced as scary red badge |
| 4 | Reads stage timeline "plan 142ms → retrieve 89ms → …" | Meaningless — assumes internal error | Dev telemetry in user UI (L520) |
| 5 | Repeats same query | Turn 2…3… — no visible difference in behavior | Turn counter without explanation of what turns do |
| 6 | Reloads | Flow reset; can't reproduce their earlier plan | No persistence |

**Pain points:** AI/real boundary unclear, fallback plan quality shown without labeling, debug UI, turn concept unexplained.

---

## Key UX Risks (ranked)

| # | Risk | Mechanism | Severity | Mitigation direction (future) |
|---|------|-----------|----------|-------------------------------|
| 1 | **Cart data-loss surprise** | `replaceCart` on every non-empty plan (L1218); existing cart silently replaced; no undo | **4** | Separate "Generate" from "Apply"; confirm dialog naming replaced items; undo/restore |
| 2 | **Generate=apply coupling** | One button does both (L1197–1219); user never reviews before cart mutation | **4** | Two-step flow: plan preview → explicit "Apply to cart" |
| 3 | **Budget ambiguity (paisa vs ₹)** | Hidden unit, aria-label only (L491); `Number(value)` = paisa; "500" → ₹5 plan | **3** | Visible ₹ label/suffix; convert input to paisa server-side; unit in placeholder |
| 4 | **Timeout/abort messaging** | Partial plan applied on stage timeout; cryptic "stage N timed out" (L508, L1226); raw errors (L1230) | **3** | Human copy: "2 of 3 items found (connection issue)"; retry button; never apply partial silently |
| 5 | **Veg-only false confidence** | Deterministic filter (index.ts L147) silently shrinks/empties plan; no feedback | **2** | Report excluded items: "3 items removed (veg only)"; empty-plan reason |
| 6 | **Multi-turn merge surprise** | Follow-up merges prior lines (index.ts L165–181); quantities mutate invisibly | **3** | Diff view turn-to-turn; "changed from ×6 to ×12" markers |
| 7 | **Empty-plan confusion** | Bare "AI plan empty" (L1227); no why/how-to-fix | **2** | Suggest loosening budget/veg, rephrase query; show catalog coverage |
| 8 | **Reload loses everything** | `aiPlan`/`planTurn` in-memory only | **2** | Persist last plan (sessionStorage) or server session |
| 9 | **Double-submit race** | No loading/disabled state; 2 clicks = 2 replaceCarts, turn +2 | **2** | `buttonLoadingState` (S1.14 exists); in-flight guard |

---

## Task-Flow Analysis

### T1 — Plan a week's shop (core)

| Step | Interaction | Failure modes | Success criteria |
|------|-------------|---------------|------------------|
| 1 | Pick store (City/Store card) | Store not picked → blocked "Pick a store first" (L1205) | Store selected |
| 2 | Type query (L489) | Empty query → "Enter a query and budget" (L1201) | Query non-empty |
| 3 | Enter budget (L491) | Unit confusion (paisa vs ₹); over-budget plan accepted silently | Budget interpreted correctly |
| 4 | Optional veg only (L493) | Over-filtering → empty plan | Plan respects constraint visibly |
| 5 | Click AI plan (L495) | No loading feedback; double-click race | Single clean request |
| 6 | Plan generated | Stage timeout → partial plan applied | All stages complete, or clear partial-labeling |
| 7 | Auto-apply to cart (L1218) | **Existing cart wiped** | User consented / was warned / can undo |
| 8 | Verify panel + status (L499–528, L1224–1228) | "AI plan empty"; total > budget unnoticed | Total ≤ budget, lines match query intent, stock badges accurate |

### T2 — Add an item to an existing plan (multi-turn)

| Step | Interaction | Failure modes | Success criteria |
|------|-------------|---------------|------------------|
| 1 | Type follow-up "also add butter" | User expects replace, gets merge (or vice-versa) | Merge semantics match user expectation |
| 2 | Click AI plan | Prior lines appended (index.ts L171); existing qty mutated | Only intended delta changes |
| 3 | Read panel | Turn counter increments w/o explanation (L502) | Delta visible vs prior turn |
| 4 | Cart reflects merge | Total drifts over budget across turns | Budget re-enforced per turn, stated |

### T3 — Correct an over-budget plan

| Step | Interaction | Failure modes | Success criteria |
|------|-------------|---------------|------------------|
| 1 | Notice total > budget (panel L503) | No budget meter/alert at apply time | Clear over-budget signal |
| 2 | Re-run with lower budget | Merge retains prior lines → total still over (index.ts L171) | Re-plan respects new budget |
| 3 | Or trim manually | No per-line edit in plan panel; must edit cart qty steppers (L1616–1626) | Per-line remove/change in plan panel |
| 4 | Verify final total | Unit error ("40000" vs "400") | Total ≤ budget, correctly denominated |

---

## Measurement Plan

### What exists today
- **Monolith analytics leg is live:** `analyticsEvent()` best-effort Redpanda emit (`faltu.analytics` topic; `apps/backend/monolith/src/server.ts` L169–173), `faltu-analytics-monitor` consumer logs (L185–188). Emitted events: `order:placed` (L1041), `order:delivered` (L1044), `order:substituted` (L991).
- **buyer-web has zero analytics calls** (grep: no matches) — frontend is uninstrumented.
- `docs/ANALYTICS_INSTRUMENTATION.md` is **Status: Planned** (target design, no client SDK shipped).

### Proposed events (client-side; implementation out of scope — spec only)
Follow `domain:action` taxonomy:

| Event | Properties |
|-------|-----------|
| `assistant:generate_clicked` | turn, hasPrior, vegOnly, budgetPaisa, queryLen |
| `assistant:plan_returned` | turn, lines, totalPaisa, abortedStage, stageCount, timedOutStages |
| `assistant:plan_empty` | turn, vegOnly, query, abortedStage |
| `assistant:apply_triggered` | turn, cartLinesBefore (conflict = >0), lines, totalPaisa |
| `assistant:apply_conflict` | turn, cartLinesBefore, linesReplaced |
| `assistant:error` | message, turn |
| `assistant:timeout` | abortedStage, turn, appliedPartial |

### Derived metrics
| Metric | Definition | Target (prototype) |
|--------|-----------|---------------------|
| Generate-to-apply rate | `apply_triggered / generate_clicked` | > 0.6 (now forced = 1.0 — auto-apply skews) |
| Plan empty rate | `plan_empty / plan_returned` | < 10% |
| Apply conflict rate | `apply_conflict / apply_triggered` | measure; expect high → data-loss signal |
| Turn depth | turns per session (before reload) | p50 ≥ 2 (multi-turn used) |
| Timeout rate | `timeout / plan_returned` | < 5% |
| Budget-overrun rate | plans with totalPaisa > budgetPaisa | < 10% |

### Lean test plan (prototype-sized)
- **5 users**, moderated, 30 min each. Recruit: 2 price-sensitive shoppers, 2 frequent q-commerce users, 1 prototype-curious (demo/evaluator).
- **Setup:** local monolith + buyer-web, `ENABLE_PROTOTYPES=true`, dev-login seed buyer, seeded demo store.
- **Tasks (from task-flow analysis):** T1 plan week's shop under ₹500; T2 add butter to existing plan; T3 fix over-budget plan. Order randomized; think-aloud.
- **Measures per task:** completion (binary), errors (count), time, post-task confidence (1–5). Session-end **SUS** + 5-min debrief (what did the AI do? where did your old cart go?).
- **Expected prototype SUS:** 40–70 band; anything ≥ 70 signals the auto-apply concern is acceptable in practice (unlikely per heuristic findings).
- **Pass/fail gates:** ≥ 4/5 complete T1 unaided; 0 users report surprise at cart replacement; all users identify budget unit correctly.

---

## Out of Scope

- Visual/design-system redesign (UI_UX_SYSTEM.md is the design reference; this doc is behavioral research only)
- Backend changes (assistant graph, budgets, merge semantics, persistence)
- Analytics implementation (events spec'd only; wiring needs a follow-up engineering ticket)
- Mobile apps, real-LLM/PSP integration, AB testing