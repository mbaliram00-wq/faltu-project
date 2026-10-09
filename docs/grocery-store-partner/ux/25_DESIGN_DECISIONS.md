# 25 — Design decisions

**Status:** Partial
**Date:** 2026-10-07

Provisional. Not an implementation approval. Not world-class.

DECISION: Product is grocery/dark-store ops for owner, manager, inventory, picker, packer, staff, multi-store.
OPTIONS: manager console only; six apps; one OS
SELECTED: one OS, split surfaces
WHY: brief requires the jobs. Shared Android cannot hold six installs.
EVIDENCE: brief REQUIREMENT. Shopify multi-role FACT. Current one-nav is FACT and fails picker.
TRADEOFF: more backend than the current API.
RISK: building UI before the API lies.
CONFIDENCE: high on the split. Low on visual details.

DECISION: IA
OPTIONS: A, B, C, D
SELECTED: D, session-stable, ≤3 destinations
WHY: A and C make the picker hunt. B drops the owner. D-with-morph fails dual-role.
EVIDENCE: task table in 04. Judge pattern from prior review. No competitor floor was seen.
TRADEOFF: staff has no unique home.
RISK: someone implements five tabs from brief section 10 anyway.
CONFIDENCE: medium

DECISION: Home
OPTIONS: sales, orders, inventory, exception, AI, command center
SELECTED: per role. Manager exception. Picker task. Inventory counts. Owner late stores.
WHY: urgency before vanity. Question 5 (how to improve) stays empty.
EVIDENCE: no fetched competitor home. Current home already leads with action. Keep that instinct, drop one-nav.
TRADEOFF: no single screenshot of "the" home.
RISK: a chart gets added to answer question 5.
CONFIDENCE: medium

DECISION: States
OPTIONS: client enums from the brief; server map
SELECTED: server map. Busy, Paused, Rider arriving, Damaged-as-location wait on fields.
WHY: a chip that does not change intake is a lie.
EVIDENCE: state-machine.ts, Store.isOpen
TRADEOFF: labels differ from the brief diagram.
RISK: implementation paints the diagram anyway.
CONFIDENCE: high

DECISION: AI, offline queue, full-count zero, shared passcode, Liquid Glass, restaurant screens
OPTIONS: build / reject
SELECTED: reject
WHY: no evidence they reduce errors. Several increase them.
EVIDENCE: Square full-count and shared passcode docs. No glass requirement in the jobs.
TRADEOFF: looks less "designed".
RISK: none if the gate holds.
CONFIDENCE: high

DECISION: What to remove from the target (not from the binary today)
OPTIONS: keep earnings tab, keep +10, keep local pick progress
SELECTED: remove from target
WHY: they train the wrong habit
EVIDENCE: 01 audit
TRADEOFF: old console stays until a slice is approved
RISK: two UXes in the repo. Name them old vs target.
CONFIDENCE: high
