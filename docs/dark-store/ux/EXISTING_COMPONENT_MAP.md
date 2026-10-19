# Existing component map

**Status:** Partial
**Date:** 2026-10-07

`apps/dark-store-mobile/src/ui.tsx`: ThemeProvider, useOpsTheme, Press, Btn, Card, SectionTitle, Pill, Kpi, Empty, SkeletonList, Toast, LiveDot.

App-local: order card, short id, toneOf, friendlyError, useNow.

Shared: `@faltu/utils/ops` (summarizeOrders, stockAlerts, statusLabel, sortOrdersForOps, statusTone). Money: `paisa()`.

Picker-mobile has its own `components/ui.tsx`, LineRow, SubstitutionSheet, ConfirmSheet, OrderCard. Do not merge by copy.

No FlashList. Orders and stock use FlatList. Home is ScrollView.
