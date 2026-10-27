# Existing role model

**Status:** Partial
**Date:** 2026-10-07

| Signal | Behavior |
|---|---|
| JWT `role` | Shown. Does not change nav |
| `storeId` | Hard scope. No switcher |
| admin / support | Complete return on `RETURN_REQUESTED` |
| partner | Accept, cancel, dispatch, restock, start pick, mark packed |
| picker / packer | Separate app. `floorJob()` packer else picker |

No owner, inventory manager, or store staff role. `Store.partnerId` is payout owner, not an in-app role.

Product requirement (this brief): those jobs exist in the UX model. Missing roles are backend requirements, not a reason to keep one console.
