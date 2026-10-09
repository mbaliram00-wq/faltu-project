# Final multi-store UX

**Status:** Partial
**Date:** 2026-10-07

## Rule

The operator always knows the active store. Name, not an id prefix.

Header: `store.name`. If the token has no store, the floor and inventory surfaces do not load. Owner surface loads the list.

## Switch

Owner list → enter store. That mints a store-scoped token. Previous token revoked.

Blocked while this user has an open pick, pack, or count. The chip is a label in that state. Judge required this. A switch mid-count writes the count to the wrong store.

Square documents team members see only assigned locations (FACT, help 5822). Same rule: the list is stores this person may enter, not every store in the company.

## Pricing and stock

Price, availability, location, count are per store. A shared catalog identity (name, brand, pack) may be shared later. Today `Product` is per `storeId` (FACT, schema). Do not design a global edit that silently changes every store.

## Not built

A dropdown on the pick line. A "all stores" stock number on the floor.
