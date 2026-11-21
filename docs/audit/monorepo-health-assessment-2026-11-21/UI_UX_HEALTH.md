# UI/UX Health

## Scope

This assessment covers only Faltu's two business categories: grocery/quick commerce and restaurant food delivery. Dine-in, travel, events, and other verticals are out of scope and were not found as product surfaces.

## Design consistency

- Web apps share `@faltu/web-tokens` (`tokens.css`, `components.css`).
- Mobile apps share RN theme tokens and `useFaltuTheme`.
- Admin and ops consoles have dedicated audit documents.
- Design quality varies by surface; some consoles are thin.

## Navigation

- Buyer web uses React Router.
- Buyer mobile is a substantial Expo app with tabs and guest browsing.
- Partner mobile/web implement accept/prep/ready flows.
- Dark-store and support consoles are task-oriented.
- Some operational apps have very few files, so navigation depth is limited.

## Search and discovery

- Catalog search uses PostgreSQL by default and optional Typesense.
- Buyer web includes search intent parsing.
- Buyer mobile includes search context and restaurant availability logic.
- Typesense reindex script exists.

## Product and restaurant details

- Grocery product detail and variant handling exist in buyer mobile tests.
- Restaurant menu availability uses `Product.listed`.
- Kitchen web renders kitchen tickets with item details.
- Nutritional/veg indicators are referenced in docs.

## Cart and checkout

- Cart is Redis-backed.
- Checkout pricing is quoted server-side.
- Buyer web has checkout and preview payable tests.
- Buyer mobile has cart pricing tests.
- Tip presets and remembered payment method are referenced in buyer mobile.

## Order tracking

- WebSocket gateway supports role-scoped channels.
- Buyer mobile has live order strip and ETA countdown.
- Rider stage and delivery proof surfaces exist.
- Ops consoles use live sockets instead of polling in several places.

## Cancellation and refunds

- Support case timeline and money exceptions are implemented.
- Returns support partial-line refunds.
- Parked buyer cancels are answerable from partner web.
- Refund ledger uses PSP idempotency keys.

## Empty and error states

- Admin web recently fixed malformed metrics handling.
- Dark-store web distinguishes endpoint failure from zero stock.
- Buyer mobile has error/availability tests.
- Empty/error handling is inconsistent across thin consoles.

## Accessibility

- Buyer mobile has a11y label tests.
- Admin web has role/alert handling.
- No full WCAG or assistive-technology audit was run in this environment.
- Localization/accessibility reviewer role exists, but device execution is absent.

## Low-end Android usability

- Mobile apps are Expo-based and target Android.
- Buyer mobile includes Android 16 inset handling.
- No physical-device or emulator performance measurement was run.
- Background location and GPS diagnostics exist for rider flows.

## Inconsistencies between applications

- App depth ranges from 2 to 222 source files.
- `manager-mobile` and `supplier-mobile` are helper-only or incomplete.
- `rider-web` and `picker-web` are thin compared with mobile counterparts.
- Some consoles use mock data or informational tabs where backend routes are absent.
- Web and mobile partner surfaces have different capability sets.

## UI/UX score: 70/100 (provisional)

Rationale: shared tokens and substantial buyer surfaces are positive; uneven app maturity, unmeasured accessibility/performance, and partial operational surfaces reduce confidence.