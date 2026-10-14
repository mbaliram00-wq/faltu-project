# 15 — Multi-store UX

**Status:** Partial

FACT: `storeId` comes only from JWT. No client fallback (web comment says the same). No switcher. Header shows `store ${short(storeId)}`, not name, though `getStore` result is in state.

Operator cannot tell stores apart by name. They also cannot operate two stores without a new token. That is safe. A switcher without server enforcement would be unsafe.

RECOMMENDATION: always show `store.name` (fallback id). No global view. No switcher. Multi-store is a later auth project.

"Which store am I operating?" fails today if two partners share a phone and only see an 8-char id. P1 copy fix, still blocked with the gate.
