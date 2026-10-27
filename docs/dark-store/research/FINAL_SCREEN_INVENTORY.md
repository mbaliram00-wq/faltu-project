# Final screen inventory

**Status:** Partial
**Date:** 2026-10-07

Provisional. Not approved to build.

| ID | Surface | Screen | Ships when |
|---|---|---|---|
| S0 | Shared | Sign-in, attributed | Token revoke exists |
| S1 | Shared | Session switch | S0, block if task open |
| S2 | Floor | My task | Assignment lock |
| S3 | Floor | Line | S2. Location may be unknown |
| S4 | Floor | Missing confirm | Reservation effect |
| S5 | Floor | Substitute confirm | In-stock list. Preference labeled if absent |
| S6 | Floor | Pack verify | Server line state |
| S7 | Floor | Release | Maps to `PACKED` or rider transition, one of them, specified in contract |
| S8 | Manager | Exceptions | Can list unaccepted today. Blocked-on-sub needs line state |
| S9 | Manager | Order detail | Read path exists. Actions per contract |
| S10 | Manager | Intake | Open/Closed now. Busy/Paused blocked on API |
| S11 | Inventory | Counts | Count session API |
| S12 | Inventory | Count session | S11 |
| S13 | Inventory | Adjust | Reason + actor API |
| S14 | Inventory | Replenish list | Low/out from available. No buy qty until velocity exists |
| S15 | Inventory | Receive | PO/receive API |
| S16 | Inventory | Catalog search/edit | Search exists. Barcode/location edit blocked on fields |
| S17 | Owner | Store list | Grant list API |
| S18 | Owner | Enter store | Switch token API |

Current dark-store-mobile screens (Home, Orders, Stock, Earnings, More, Dispatch, Supply, Alerts, Profile) are the live console. They are not this inventory. Do not add these IDs into that file until the gate in FINAL_IMPLEMENTATION_GATE.md is approved.

Picker-mobile already has a local pick UI. It is not this spec. Do not merge it by copying the local progress map.
