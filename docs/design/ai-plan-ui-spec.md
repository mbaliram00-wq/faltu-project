# AI Plan Panel — UI Spec (Smart card, buyer-web)

**Last Updated:** 2026-08-19
**Status:** Implemented

Target: "Smart (AI + loyalty)" card in `apps/buyer-web/src/main.ts` (~L487–536), `ENABLE_PROTOTYPES` path. Redesign of the plan block only — composer stays. Data shapes from `packages/modules/shopping-assistant/src/index.ts` (`AssistantResult`: `lines`, `totalPaisa`, `stages[{name, kind: 'llm'|'deterministic', ms, timedOut?}]`, `abortedStage?`).

## Concept

Conversation-style plan panel inside the existing `.card`:

```
[ composer: query input · budget paisa · veg only · AI plan (accent) · Stop (while running) ]
[ turn history — most recent first ]
  ┌ Turn 2 ────────────────────────────── ₹4,120 ─┐
  │ "milk, eggs and paneer for the week"  3 lines   │
  │ 1. Amul Taaza 500ml       ×2   ₹120   [in stock]
  │ 2. Farm Eggs (6-pack)     ×1   ₹90    [in stock]
  │ 3. Paneer 200g            ×1   ₹150   [low stock]
  │ ▸ pipeline (8 stages)                         │
  └───────────────────────────────────────────────┘
  ┌ Turn 1 ... ┐
```

Per turn: header (turn #, query echo, joined-₹ total, line count) → line list with stock badges → collapsed stage pipeline (`<details>`). Generating = pending turn card with skeleton rows + composer "Stop". Abort/error = terminal card state with retry.

## Token Map (tokens.css — no raw hex in code)

| Role | Token | Notes |
|---|---|---|
| Panel card bg | `--color-surface` | existing `.card` |
| Card border | `--color-border` | hairline |
| Turn card bg | `--color-bg-raised` | nested panel on surface |
| Turn card border | `--color-border` | |
| Text | `--color-text` / `--color-text-secondary` / `--color-text-muted` | hierarchy by weight/size, not tint |
| Inputs, buttons | existing `textarea/select`, `button`, `button.ghost` | focus ring already global |
| Primary action | `--color-accent` (bg) + `--color-surface` (text) | "AI plan" button — single accent, action only |
| Destructive/Stop | `--color-danger` / `--color-danger-hover` | "Stop" ghost-danger variant |
| Success badge | `--color-status-success` on `--color-status-success-surface` | in stock |
| Warning badge | `--color-status-warning` on `--color-status-warning-surface` | low stock |
| Error badge | `--color-status-error` on `--color-status-error-surface` | not in catalog / timed out |
| Info badge | `--color-status-info` on `--color-status-info-surface` | deterministic stage chips |
| Skeleton | `--color-skeleton-base` / `--color-skeleton-glow` | shimmer |
| Focus | `--color-focus-ring` (global `:focus-visible` in tokens.css) | never override |
| Scrim/z | n/a (no overlay in this panel) | |

Dark mode: no component overrides — `html.dark` swaps every token above (surface `#1e293b`, status 400-shades, skeleton `#1e293b`/`#334155`). Ship light-first, verify dark once.

## State Palette

| State | Trigger | Visual |
|---|---|---|
| idle | no turns yet | `.plan-empty` muted hint, no cards |
| generating | submit clicked | pending `.plan-turn--pending`: 3 skeleton rows (shimmer), composer button disabled, ghost "Stop" appears; status line `role="status"` |
| success | result with lines | normal turn card; badge per line |
| empty result | result, 0 lines | `.plan-turn--empty`: muted "No items matched — try a different query or higher budget" |
| aborted | `abortedStage` set | pipeline shows `.stage-chip--timeout` on that stage; header badge `stage <name> timed out` (error surface) |
| error | fetch/parse rejection | `.plan-turn--error`: error-text message + ghost "Retry" (re-runs same query/budget) |

Loading skeleton (reuse LEE pattern, UI_UX_SYSTEM §Loading):

```css
.plan-skeleton-row {
  height: 1rem; /* text/body line */
  background: linear-gradient(90deg,
    var(--color-skeleton-base) 25%, var(--color-skeleton-glow) 50%, var(--color-skeleton-base) 75%);
  background-size: 200% 100%;
  animation: plan-shimmer 800ms linear infinite; /* right-to-left per WSkeleton */
  border-radius: 4px;
}
@media (prefers-reduced-motion: reduce) {
  .plan-skeleton-row { animation: none; background: var(--color-skeleton-base); }
}
```

## Spacing / Type / Density

Buyer surfaces never below `density/default` (UI_UX_SYSTEM §10). All values resolve to tokens:

| Element | Spec | Token basis |
|---|---|---|
| `.card` padding | 16px | existing `space/md` — keep, matches app |
| `.plan-turn` padding | 12px | `space/sm` (nested compact) |
| `.plan-line` row padding | 6px 0, row gap 8px | `space/xs` gaps, `space/2xs` half-step |
| `.row` composer gap | 8px | existing `.row` (0.5rem) |
| `.plan-turn-head` gap | 8px | `space/xs` |
| Stage chip gap | 4px | `space/2xs` |

| Text | Token | Usage |
|---|---|---|
| 12px/16 | `text/caption` | badges, stage chips, timestamps |
| 13px/18 | `text/body/sm` | query echo, meta, status line |
| 14px/20 | `text/body` | line names, stock text |
| 14px/20 semibold | `text/button` | "AI plan" button label |
| 20px/26 semibold, tabular | `text/price` | ₹ total in turn header |
| 10px/14 medium, uppercase +8% tracking | `text/overline` | "TURN 2" label (decorative only — 10px min rule) |

Prices: tabular figures (`font-variant-numeric: tabular-nums`) — totals don't jitter. Money: paisa → `Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'})`, omit trailing zeros.

## Component Inventory

All new classes, vanilla-TS `render()` friendly (string templates, no framework):

| Class | Purpose |
|---|---|
| `.plan-composer` | wraps composer row; marks the panel's action zone |
| `.plan-empty` | first-use hint when history empty |
| `.plan-history` | turn list container, `flex-direction: column-reverse`-free — render newest first |
| `.plan-turn` | one conversation turn card (surface-raised panel) |
| `.plan-turn--pending` | generating state: skeleton rows, "Stop" visible |
| `.plan-turn--empty` | 0-line result state (muted copy, no error styling) |
| `.plan-turn--error` | failure state: error text + retry |
| `.plan-turn-head` | header row: turn label, query echo, meta |
| `.plan-turn-meta` | right-aligned line count + ₹ total (tabular) |
| `.plan-turn-query` | echoed user query (ellipsis, 1 line) |
| `.plan-lines` | line list (reuse `.list` row pattern) |
| `.plan-line` | item row: name · qty · price · badge |
| `.plan-line-name` | product name or raw id fallback |
| `.plan-line-qty` | `×N` muted |
| `.plan-line-price` | line ₹, tabular |
| `.badge` / `.badge--ok` / `.badge--warn` / `.badge--missing` | base + variant badges (replaces ad-hoc inline-styled `.badge`) |
| `.stage-pipeline` | `<details>` wrapper, `summary` = "Pipeline · N stages · Xms" |
| `.stage-chip` | one stage: name + ms |
| `.stage-chip--llm` / `.stage-chip--det` | kind marker (info badge for det, plain for llm — accent never decorative) |
| `.stage-chip--timeout` | timed-out stage (error surface + error text) |
| `.plan-abort-badge` | header badge when `abortedStage` set |
| `.plan-status-line` | `role="status"` live region for generation/abort/result text |
| `.plan-skeleton-row` | shimmer row for pending card |
| `.plan-stop` | ghost-danger "Stop" button (visible only while generating) |

Badge classes: base `.badge` = caption 12px/600, `border-radius: 4px`, `padding: 1px 6px`, uppercase. Variants only swap bg/text token pairs — no raw hex anywhere.

## Responsive / A11y

**Mobile (≤480px):** `.plan-turn-head` wraps (query 1 line, meta below-left); `.plan-lines` rows stay 2-line safe (name can wrap, qty+price fixed right); stage chips wrap with 4px gaps. Composer `.row` already wraps. No horizontal scroll — `pre`-style overflow not used here.

**Keyboard/focus:** every control covered by global `:focus-visible` (2px `--color-focus-ring`, 2px offset) — do not add `outline: none` anywhere. `<details>` summary is natively focusable; give it 12px tap padding.

**Live regions:**
- `.plan-status-line` `role="status"` (polite): announce "Generating plan…", "Plan ready · 3 lines · ₹4,120", "Stage plan timed out", "Failed — retry".
- Turn history insertion: wrap history in `aria-live="polite"` so a finished turn is announced without moving focus (composer keeps focus).

**Contrast (badge text on `--color-surface` `#ffffff`, light):**

| Badge | Text color | Ratio |
|---|---|---|
| ok | `--color-status-success` `#047857` | 5.5:1 (AA) |
| warn | `--color-status-warning` `#b45309` | 5.0:1 (AA) |
| missing / timeout | `--color-status-error` `#dc2626` | 4.8:1 (AA) |
| info (det) | `--color-status-info` `#475569` | 7.6:1 (AA) |

Dark mode (text on `--color-surface` `#1e293b`): success `#34d399` 7.6:1 · warning `#fbbf24` 8.8:1 · error `#f87171` 5.3:1 — all AA. Muted body text `--color-text-muted` `#64748b` on white = 4.75:1 (AA) — safe for metadata.

**Reduced motion:** shimmer/pulse off (static `--color-skeleton-base` fill), per `prefers-reduced-motion: reduce`. No other motion in panel (expansion is instant `<details>` toggle).

## Implementation Notes (for the implementer)

- Current state is a single `aiPlan` + `planTurn` counter (main.ts L57–66). History = extend to `plans: AssistantResult[]` (or `{plan, query}[]`), newest first. Pure client-side array — no persistence (out of scope).
- Turn # = index from newest; query echo from the submit handler's captured `query` (main.ts L1198), not `lastPlanQuery` alone.
- Header ₹ total = catalog-joined sum (`products.find(pr => pr.id === l.productId)`) — current behavior (main.ts L503–506). `totalPaisa` may differ when merge prices prior lines at 0; header shows joined total, consistent with lines displayed.
- Stock badge logic (main.ts L514–515): product found & `available >= quantity` → ok; found & short → warn; not found → missing.
- Stage chips: iterate `stages` in order; `timedOut` → timeout chip + `abortedStage` badge in header. Total line: `Σ ms` + `(total-budget)` flag when `abortedStage === 'total-budget'`.
- "Stop" = client-side discard of in-flight render (optional `AbortController`); backend cancellation out of scope. Keep button enabled only while generating.
- Wiring: extend existing `render()` template string at L499–524; handlers stay in the `on(...)` block at L1197. No new files beyond style.css additions.

## Out of Scope

Backend/API changes · conversation persistence · LLM streaming · composer layout changes · other cards in the Smart section (Gourmet, Pro/membership) · `@faltu/ui` migration (use tokens directly, per UI_UX_SYSTEM live note).