# Buyer voice search

**Status:** Partial — Implemented on Android (real ASR + E2E-verified handshake); iOS config-only, NOT VERIFIED (no mac). Mode A live; Mode B partial; Mode C/D out of scope this pass.

Implements the voice-search portion of the approved spec (Phases P0–P6). Related: [buyer-search.md](buyer-search.md).

## 1. Scope

| Mode | Spec ask | Status |
|---|---|---|
| A — voice → search | Speak → transcript → search query + recents + results | ✅ Implemented |
| B — structured voice | budget / category / inStock intents → server params | 🧪 Partial — `search-intent.ts` parses budget+category+inStock; **diet/veg UNSUPPORTED (documented, not faked)** |
| C — voice cart | "add 2 liters milk" → cart line | ❌ Out of scope |
| D — voice checkout | spoken confirm → order | ❌ Out of scope |

ASR is on-device (Android `expo-speech-recognition`, web Web Speech API); intents reuse the existing search pipeline.
One backend seam exists (added 2026-10): on commit, SearchScreen fire-and-forgets `POST /ai/voice-intent`
(monolith `ai-routes.ts` — server-side classification for observability/future surfaces). The **local parse stays the
source of truth**: the screen never waits on or blocks on that call, and a server failure is invisible to the user.

## 2. Architecture (mobile)

```
Home search row mic (testID home-voice) ──┐   Search header mic (testID voice-mic)
  route param { voice: <nonce> } ─────────┼─→ auto-start / tap start
                                          ▼
SearchScreen voice panel
  → useVoiceSession() hook
      adapter.ts        — expo-speech-recognition wrapper (start/stop/cancel/permission)
      useVoiceSession   — reducer state machine + logEvent breadcrumbs
  → overlay panel (testID voice-panel): status line, partial/final transcript,
    low-confidence confirm bar, error card, permission-denied card
  → on commit: setSearchQuery + commitRecent() → existing SearchContext fetch
                   └→ fire-and-forget POST /ai/voice-intent (server seam, fail-silent)
```

Reducer states: `idle → requesting_permission → starting → listening → (partial) → finalizing → committed | error | low_confidence | cancelled`.

**Reducer invariant (tested):** the `ERROR` action is ignored in `idle`, `cancelled`, `low_confidence`, and `finalizing` — a late native `no-speech` after a final can never hijack a parked or already-committed transcript.

Error copy: `VOICE_ERROR_COPY` (SearchScreen) maps native codes to honest friendly strings (`no-speech`/`nomatch` → "Didn't catch that. Try again.", `not-allowed` → settings guidance, …). Raw codes never reach the user.

Local analytics (`logEvent` → Sentry breadcrumb / dev console, same pattern as `search.*`): `voice.start` (`lang`), `voice.final` (`lang`, `confidence`), `voice.success`, `voice.cancel`, `voice.error` (`kind`). Not forwarded to `POST /analytics/events`.

## 3. Capability matrix (REAL / MOCKED / BLOCKED)

| Capability | E2E verdict | Evidence |
|---|---|---|
| Android mic permission grant/deny | REAL | system dialogs driven by Maestro; deny path asserted |
| Native ASR start (service handshake) | REAL | spike: system green mic chip + real `no-speech` error → friendly copy, no seam involved |
| Transcript capture (spoken words → text) | MOCKED | emulator ASR unreliable/slow — flows dispatch reducer actions via `__DEV__` test seam (`voice-test-partial/final/final-low/nospeech`) |
| Commit path (transcript → query → recents → fetch) | REAL | seam feeds the same reducer the native events do |
| iOS ASR | BLOCKED — NOT VERIFIED | `app.json` has mic/speech usage strings; no mac/simulator here |
| Web Web Speech | REAL (manual) | Chrome/Edge `webkitSpeechRecognition`, `lang=en-IN` |

Seam buttons render only in `__DEV__` builds and require an active session (`voice-test-seam` visible); they are invisible in release.

## 4. buyer-web

`apps/buyer-web/src/main.ts` `#voiceSearch`: Web Speech API, `en-IN`, single recognition at a time (module-level `activeVoice`; second click = cancel toggle), friendly `VOICE_WEB_ERRORS` copy (no raw codes), recording state via `.icon-btn--recording` + aria-label. No analytics layer exists on buyer-web — nothing to emit.

## 5. E2E suite

`apps/buyer-mobile/.maestro/voice/` — run:

```bash
scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/voice
```

| Flow | Asserts |
|---|---|
| `00-real-stop-cancel` | real mic tap → native listening seam → Stop closes panel, input stays empty (placeholder) — native start proof + "commits nothing" |
| `01-listen-commit` | partial → final seam → transcript in `search-input` + recents chip + panel dismissed |
| `02-low-confidence` | low-confidence parks in confirm bar; only explicit tap commits |
| `03-no-speech-error` | seam `nospeech` → honest copy → retry recovers (seam tap guarded by error→retry runFlow) |
| `04-permission-denied` | deny at system dialog → recovery copy, not a dead end |
| `05-home-voice-entry` | mic on Home (`home-voice`) opens Discover already listening; dismiss leaves input empty |

Shared preamble hardening (all search+voice flows): `search/setup.yaml` pins Grocery inside a
`retry` that *proves* the mode via the home row's mode-specific placeholder — the pill tap can
no-op while location resolves and mode can flip after the tap (storage hydration race).

**Permission quirks (learned the hard way):**

- Bare `launchApp` **re-grants** revoked permissions — the denied flow must be self-contained (never run the shared search preamble, whose bare `launchApp` line grants).
- Dialog button id varies with denial history: `permission_deny_button` vs `permission_deny_and_dont_ask_again_button` — guard both.
- Maestro's dialog automation can auto-click GRANT during flow polling — the flow's deny guard must win the race (tap immediately).
- Text asserts need exact element text; input-emptiness is proven via placeholder `Search products, brands & essentials…` (never `assertNotVisible "butter 500ml"` — recents chips persist across flows).


## 6. Bihar-first manual phrase acceptance suite

**Purpose:** validate the recognizer/transcript path on supported Android devices without overstating the capability. The current Bhojpuri locale uses the platform's Hindi (India) recognizer and forces transcript review; this table is a test corpus, not a claim that each phrase is recognized correctly today.

| Language / register | Spoken phrase | Expected meaning to verify after transcript review |
|---|---|---|
| Bhojpuri | आधा किलो आलू भेजीं | आलू; 500 g |
| Bhojpuri | डेढ़ लीटर दूध दीं | दूध; 1.5 L |
| Bhojpuri | एक किलो प्याज चाहीं | प्याज; 1 kg |
| Bhojpuri | चना सत्तू आधा किलो | चना सत्तू; 500 g |
| Bhojpuri | सरसों के तेल के एक लीटर | सरसों तेल; 1 L |
| Bhojpuri | भुना चना दू सौ ग्राम | भुना चना; 200 g |
| Hindi | एक किलो टमाटर | टमाटर; 1 kg |
| Hindi | दही पांच सौ ग्राम | दही; 500 g |
| Hindi | बिस्कुट के दो पैकेट | बिस्कुट; 2 packs |
| Hindi (food) | लिट्टी चोखा | restaurant/dish search retains both dish terms |
| Hindi (food) | समोसा चार पीस | समोसा; 4 pieces where the product/menu supports count |
| English control | Amul butter 200 gram | Amul butter; 200 g |

### Recording protocol

Run this suite on each supported physical Android model and OS version; record device model, Android version, recognizer locale/provider, app build, language selected, quiet/noisy environment and run timestamp. Use at least three repetitions per phrase. Capture the recognizer's raw transcript before the buyer edits it, the final reviewed query, the resolved product/dish, and quantities/units preserved by the search intent. Record a miss rather than silently correcting the transcript in the test notes.

Report:
- Phrase retention: key product/dish terms retained.
- Quantity retention: numeric quantity and unit retained where the parser supports them.
- Intent correctness: grocery vs food mode and search destination.
- Recovery: low-confidence / incorrect transcript stays uncommitted until the buyer confirms or edits.
- Control comparison: Hindi and English behavior remains unchanged.

Acceptance must be reviewed by a native Bhojpuri speaker. Do not use this manual corpus, the locale mapping unit test, or the DEV transcript seam as evidence of a Bhojpuri-specific ASR model or production recognition accuracy.

## 7. Gates

```bash
npx tsc -p tsconfig.json --noEmit   # buyer-mobile — clean
npx vitest run                      # buyer-mobile — 317 tests (voice: 15)
npx tsc -b && npx vitest run        # buyer-web — clean, 45 tests
```
