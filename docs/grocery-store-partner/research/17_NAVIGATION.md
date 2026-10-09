# 17 — Navigation

**Status:** Partial

SELECTED: keep custom bottom tabs. Do not wire unused `@react-navigation/bottom-tabs` for its own sake.

| Tab | Label today | Keep |
|---|---|---|
| dashboard | Home | yes |
| orders | Orders | yes |
| inventory | Stock | yes |
| statements | Earnings | yes, until a decision moves it |
| more | More | yes. Dispatch, supply, alerts, profile stay here |

Store name belongs in the header, not a sixth tab.

Deep links not approved. Picker app is a separate binary; a "Pick" tab that cannot pick is a trap.

Badge: unread count on More/alerts already. Home does not badge SLA breaches in the tab bar. P2, not in this gate.

RECOMMENDATION: no navigation code until gate reopens. First nav change, if any, is label rename to **Faltu Grocery Store Partner** on the sign-in title only. Tabs stay English until i18n exists.
