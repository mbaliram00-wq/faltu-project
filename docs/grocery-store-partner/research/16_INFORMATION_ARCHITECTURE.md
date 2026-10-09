# 16 — Information architecture

**Status:** Partial

## Models

| Model | Shape | Speed | Discoverability | Scale | Load | Role fit | Multi-store | Verdict |
|---|---|---|---|---|---|---|---|---|
| A current | Home, Orders, Stock, Earnings, More | 3 | 2 | 3 | 3 | 2 | 2 (single store) | **selected interim** |
| B Tasks | Tasks, Orders, Inventory, Store, More | — | — | — | — | — | — | REJECT. No task API |
| C Products | Home, Orders, Products, Inventory, More | — | — | — | — | — | — | REJECT. Catalog editor has no API |
| D Role-adaptive | per job | — | — | — | — | — | — | REJECT. Roles do not exist |
| E Task-centric | pick/pack first | — | — | — | — | — | — | REJECT. That is picker-mobile |

Scores only for A. Others unscored because they are not buildable on current auth/data. Scoring fiction is how bad IA gets approved.

## SELECTED

**Model A, unchanged**, until a product decision says this app absorbs picker-mobile.

WHY: evidence priority is operator efficiency on the **real** job this binary does (accept, watch, dispatch, crude restock). A new IA that promises pick/scan/pack would fail the truthfulness test already written in picker-mobile. Role-adaptive nav with one role is decoration.

Earnings as a tab is weak (often empty). Not worth a new IA. Optional later: move Earnings under More. Not approved — it is a nav change during a blocked gate.
