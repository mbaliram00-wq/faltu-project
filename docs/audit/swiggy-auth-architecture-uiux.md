# Swiggy Authentication Architecture & UI/UX — Evidence and Faltu Implementation

**Status:** Research and implementation brief  
**Prepared:** 2026-10-28  
**Scope:** Publicly observable authentication and onboarding flows; Faltu buyer, restaurant partner, store/picker, rider, support and admin apps.

> This document distinguishes (1) direct public evidence, (2) observations from Faltu source, (3) reasonable product inferences, and (4) unknown Swiggy internals. It is not a claim to possess Swiggy source code, private APIs or internal architecture. Use Swiggy as a reference for interaction patterns, not for copied branding, assets, text or proprietary implementation.

## 1. Executive recommendation

Build a **shared Faltu authentication system with separate app experiences**, not a single role picker for all users.

- **Buyer:** phone → OTP → restore buyer session → intended shopping/food destination.
- **Restaurant owner/authorized partner:** registered phone → OTP → resolve existing partner + outlet membership → dashboard, or a clearly separate new-partner application flow → pending review.
- **Store staff/picker/manager:** organization-provisioned identity → OTP/approved credential → server-verified active Staff assignment → assigned store.
- **Rider:** approved or invited identity → phone verification → onboarding/approval state → online eligibility only after approval.
- **Support:** standard authenticated support identity; narrowly scoped access and audited impersonation only if the product explicitly requires it.
- **Admin:** provisioned identity, strong authentication and MFA/step-up for privileged operations; no public admin registration.

Share UI primitives, OTP policy presentation, API-client behavior, session handling, localization and telemetry conventions. Keep role policy, onboarding lifecycle, access scopes and app navigation explicit.

## 2. Evidence ledger

### A. Verified public evidence

1. **Restaurant partner phone-first access.** The public Google Play listing for Swiggy Partner says sign-up is by phone number and describes owner-only access. It also documents operational functions including order management, menu changes, complaints, ratings and business insights. Source: https://play.google.com/store/apps/details?id=in.swiggy.partnerapp (checked 2026-10-28).
2. **Delivery partner acquisition flow.** Swiggy's public rider-registration page shows a form with name, city and mobile number plus “Get OTP”, then describes the stages as downloading the rider app, filling in details/documents and receiving the joining kit. Source: https://ride.swiggy.com/en (checked 2026-10-28).
3. **Public partner web app.** https://partner.swiggy.com/login is a JavaScript application; a text fetch returns only the JS-shell/enable-JavaScript message. This establishes the public entry point but not a full live login trace.
4. **Swiggy-authored buyer onboarding case study.** The Swiggy Design article dated 2023-09-25 discusses onboarding flow design, sequence, authentication mode choices, location flow, and observed trade-offs when sign-up is forced. It states that forced sign-up reduced movement to the home page and that a revised flow improved sign-up success and acquisition. Source: https://medium.com/swiggydesign/swiggy-nux-case-study-aed6eb564655
5. **Public OTP UI image evidence.** The Swiggy Design article includes image references showing a phone-number form with +91, a Get OTP action, six OTP cells, retry cooldown and an invalid-code state with alternate verification options. This is evidence for the flow in that published case study, not proof that every current Swiggy app uses identical screens.

### B. Verified Faltu repository evidence (private repository; checked via connected GitHub)

- Repository: https://github.com/mbaliram00-wq/faltu-project (private; default branch `master`).
- `docs/AUTHENTICATION.md` documents phone OTP endpoints `POST /auth/otp/send` and `POST /auth/otp/verify`, refresh/logout, server-side role checks, store binding from active Staff rows and browser cookie/CSRF mode.
- `apps/buyer-mobile/src/screens/AuthScreen.tsx` implements phone → OTP, input validation, server-driven OTP length/resend cooldown, accessibility labels and errors.
- `apps/restaurant-mobile/src/auth-screen.tsx` implements partner phone/OTP and explanatory partner onboarding content.
- `docs/audit/swiggy-partner-auth-evidence.md` already records external references and a Faltu mapping. It is historical and should be updated when new evidence is collected; do not treat each claim in it as equal-quality evidence.
- Repository UI notes in `docs/IMPLEMENTATION_STATUS.md` explicitly caution that some specifications are aspirational. Code remains the source of truth.

### C. Reasonable inferences (not claims about Swiggy internals)

- Phone-first authentication is a low-friction fit for Indian commerce and partner workflows.
- A partner's phone should map to trusted partner/organization membership, not client-selected role.
- Application identity should be separate from eligibility/approval and resource scope.
- Buyers benefit from delaying sign-in until needed, where product requirements and existing backend routes permit browsing without a session.
- OTP error, cooldown, wrong-code and provider-failure states need explicit UI.

### D. Unknown and not to be fabricated

- Swiggy's private service topology, databases, token format, cookie names, JWT/session lifetime, refresh protocol, internal gateway architecture, authorization middleware, rate-limit thresholds, fraud signals, staff provisioning APIs and source code.
- Exact current production screens that are only rendered by an authenticated/dynamic JavaScript app.
- Any private endpoint discovered by guessing or unauthorized probing.

Do not reverse-engineer credentials, bypass controls, automate login against private systems or copy proprietary code. Keep observations limited to normal authorized public use and published evidence.

## 3. Reference interaction patterns and Faltu adaptation

| Evidence-backed pattern | Faltu adaptation | Do not copy |
|---|---|---|
| Buyer phone number with +91 and a clear OTP CTA in published onboarding material | Compact phone input, explicit India code, single primary CTA, inline terms/privacy links | Swiggy wordmark, orange identity, illustrations, exact text/layout assets |
| OTP screen shows the destination number and supports cooldown/error feedback in published images | Show masked number, editable back action, server-provided cooldown, pasted OTP and native autofill | Assumed current Swiggy backend or exact error semantics |
| Partner app is described as owner-only phone sign-in | Resolve account and outlet membership on server; unauthorized number gets a safe registration/help path | Trusting a client role field |
| Rider acquisition has a separate form and document stages | Separate application/onboarding from login and from approval/online eligibility | Treating successful OTP as rider approval |
| Buyer onboarding study discusses the cost of forced sign-up | Allow browse-first for public catalogue where backend supports it; request auth at protected action | Forcing a location permission or login before explaining why |

## 4. Target Faltu authentication architecture

### 4.1 UI and client layers
- Shared design tokens: typography, spacing, input/button sizes, focus/disabled/loading states, error styles, light/dark theme and reduced-motion behavior.
- Shared phone/OTP form presentation; platform-specific keyboard and autofill integration.
- App-specific screens and navigation. Do not build a giant role-switcher screen.
- Shared API client: explicit browser-cookie mode vs native-token mode; typed error mapping; request cancellation and duplicate-submit protection.
- Native session store: OS-backed secure storage for tokens if the native architecture uses bearer tokens. Never persist auth tokens in AsyncStorage.
- Browser session: HttpOnly session/refresh cookies plus a CSRF mechanism for state-changing requests; avoid JS-readable persistent bearer tokens.

### 4.2 Backend request flow

```text
Client (buyer / partner / staff / rider / admin)
          |
          v
Phone normalization + server-enforced send limits
          |
          v
OTP challenge store (short TTL, keyed digest, attempt controls)
          |
          v
SMS provider adapter -> delivery result / safe failure
          |
          v
Atomic OTP consume and identity lookup
          |
          +--> Buyer: create/find buyer only on buyer path
          +--> Partner: resolve partner membership / staged application
          +--> Staff: resolve active Staff assignment
          +--> Rider: resolve approved rider account
          +--> Support/Admin: resolve provisioned privileged identity
          |
          v
Current account status + role + resource scope checks
          |
          v
Session issuance (cookie for web; platform-secure token store for native)
          |
          v
Authorization on every protected request; revocation/expiry
```

This is a **recommended Faltu design** grounded in the existing repository's documented routes, not a description of Swiggy's internal architecture.

### 4.3 Trust boundaries
- Client-supplied `role`, `storeId`, `restaurantId`, `approved` or `mfaVerified` never grant privileges.
- The backend resolves identity from verified phone plus existing/invited account data.
- Active staff assignment determines store scope; partner ownership/membership determines outlet scope.
- Rider verification does not equal rider approval or online eligibility.
- Account suspension/revocation must affect protected operations regardless of token TTL.
- Privileged actions require real backend-enforced step-up/MFA or remain disabled.
- The SMS provider must be configured and operational before OTP-based production login is approved.

## 5. App-by-app UI/UX spec

### Buyer mobile and web
**Phone step**
- Faltu brand and clear “Sign in to continue” heading.
- Country code +91 separated from the 10-digit field.
- Numeric keyboard; paste/autofill supported; clear validation.
- One primary “Continue”/“Get OTP” button; disabled until valid and while request is pending.
- Short privacy/terms line and an accessible error region.
- Where the API allows, let a buyer browse public grocery/restaurant discovery without auth; trigger sign-in at checkout/account-specific actions.

**OTP step**
- “Enter the 6-digit code sent to +91 ••••••1234”.
- Single logical OTP field with six visual cells (not six inaccessible inputs), paste support, Android/iOS OTP autofill.
- Resend countdown sourced from server policy; no client-only bypass.
- Change number, request retry after cooldown, clear invalid/expired error copy.
- Preserve destination/checkout intent and cart across login.
- On session restore failure, show retry or sign in; never loop infinitely.

### Restaurant partner web/mobile
**Existing partner**
- “Sign in to your Faltu restaurant” with registered phone and OTP.
- If multiple outlets are associated, show an outlet selector after authentication, populated only from server membership.
- Display pending, rejected, suspended or missing-access states with an actionable support/registration path.

**New partner application**
- A separate “List your restaurant” application flow: contact + restaurant identity/location, submit application, verify contact, show application status.
- Verification creates no approved operational access by itself.
- Admin approval controls whether the outlet can accept orders.
- Document requests (e.g., FSSAI/business/bank information) should be incremental, with clear privacy and status copy; request only what Faltu's compliance requirements actually need.

### Dark-store and picker apps
- Branded staff sign-in, minimal form, fast re-entry.
- Identity must be provisioned/invited; OTP must not create staff roles.
- After login, resolve assigned store on the server.
- If no active assignment: neutral “Your account is not assigned to an active store” screen with support path; never show another store's dashboard.
- Distinguish loading, offline, rejected OTP, inactive account and session expiry.

### Delivery rider app
- Existing rider sign-in: phone → OTP → show application/approval state.
- New rider application is a separate flow for identity, city/area, vehicle details and required documents, based on Faltu policy.
- Explicit status steps: application submitted → documents pending → review → approved → eligible to go online.
- Successful authentication alone never enables accepting orders.
- Clear location permission rationale, GPS-off state, low connectivity and support/emergency access where safe.

### Admin mobile/web
- Provisioned account only; no public admin registration.
- Prefer strong authentication with a real second factor for privileged roles.
- Clear session timeout and reauthentication.
- Restrict refunds, payout changes, role changes and dispatch overrides to authorized actors with backend-enforced step-up.
- Show access denied without revealing sensitive user/account existence.
- Audit every sensitive action.

### Support console
- Standard scoped support sign-in; do not use pasted JWT as a production auth method.
- Support role cannot inherit admin privileges.
- Any user impersonation/support view needs explicit purpose, authorization, visible indication and audit logging if product requirements justify it.

## 6. Visual system: “Faltu-native, familiar interaction”

Reuse Faltu's existing design tokens from `packages/modules/web-tokens` and the active mobile theme. Do not create a competing authentication design system.

Suggested hierarchy:
1. Small Faltu identity mark.
2. A clear, outcome-based heading.
3. One short explanation.
4. A large phone or OTP field with visible label.
5. One primary full-width CTA.
6. Inline error/help/retry row.
7. Quiet terms/privacy copy.
8. On partner onboarding only, short process explanation and documents checklist below the primary sign-in card.

Quality targets:
- Native feel, not a desktop form shrunk to phone width.
- At least 44 pt-ish/touch-friendly targets (follow existing cross-platform token rules and platform guidance).
- Visible focus ring on web and accessibility labels on native.
- Contrast checked in both themes.
- Avoid animations that delay interaction; keep transition motion subtle.
- No password field unless a specific existing/admin auth provider requires it.
- Bhojpuri/Hindi can be added through existing locale infrastructure, prioritizing plain language and not translating protocol or security errors ambiguously.

## 7. Required flow/state matrix

| State | Buyer | Partner | Staff/picker | Rider | Admin |
|---|---|---|---|---|---|
| Initial | Phone | Registered phone / apply | Provisioned identity | Phone / apply | Provisioned identity |
| OTP sent | Masked destination + cooldown | Same | Same | Same | Provider-supported auth |
| Wrong/expired OTP | Inline error, preserve phone | Same | Same | Same | Inline error |
| Unknown identity | Buyer sign-up if allowed | New application/help | No account creation | Application path | Generic denial |
| Pending approval | N/A | Outlet pending | Activation/assignment pending | Rider review pending | N/A |
| Suspended | Sign-in denied safely | Access denied/help | Access denied | Online access denied | Access denied/audit |
| Offline/provider fail | Retry, truthful status | Retry/help | Retry | Retry | Fail closed for sensitive operation |
| Session expired | Return to intended action | Reauthenticate | Reauthenticate | Reauthenticate | Reauthenticate |
| Wrong organization | N/A | Outlet not assigned | Store not assigned | N/A | Scope denial |

## 8. Evidence and UX research plan

1. Keep the public Swiggy partner listing and Swiggy Design onboarding article as primary evidence.
2. Capture authorized screenshots of publicly visible/login states only; record date, URL/app version, platform and whether login was required.
3. Label each claim as direct observation, public publisher claim, inference or unknown.
4. Do not automate OTP abuse, bypass access controls, inspect private endpoints or use other users' credentials.
5. Compare Faltu's own screens against the evidence with a checklist: steps, form labels, error/retry, accessibility, role gating, approval state, session restoration and safe failure.
6. Test Faltu on a low-end Android device and small viewport; record screen-reader and network-failure results.
7. Measure conversion and reliability only with privacy-preserving event names: auth screen viewed, send requested/succeeded/failed, verify succeeded/failed, session restored, abandonment. Never log phone, OTP or token.

## 9. Implementation phases and acceptance criteria

### Phase A — evidence and design alignment
- Evidence file reviewed and claims graded.
- Current Faltu routes/components inspected before modifications.
- Faltu design tokens retained.
- Six app flows documented.

### Phase B — shared UI/state quality
- Phone normalization and server policy reused.
- Busy, disabled, invalid, cooldown, network-failure and session-restoration states tested.
- OTP autofill/paste/accessibility verified on available platforms.
- No duplicate submissions or lost intended navigation/cart state.

### Phase C — role and lifecycle
- Server-only role/resource assignment verified.
- Partner registration stays unapproved until authorized review.
- Store/picker/rider provisioning and active assignment required.
- Suspended/deactivated user denied on protected routes.
- Privileged action blocked unless genuine step-up verified.

### Phase D — production readiness
- Production SMS provider configured in deployment.
- Browser cookie/CSRF integration test passes.
- Native secure storage tests pass.
- Production builds and monorepo checks pass.
- Low-connectivity and accessibility test evidence recorded.

## 10. Required test cases

- Valid and invalid phone normalization including +91 and bare 10-digit input.
- OTP valid, invalid, expired, replayed, rate-limited and concurrent verification.
- SMS provider unavailable/misconfigured; never report delivery success falsely.
- Unknown buyer creates only a buyer when the buyer path permits it.
- OTP cannot create partner/staff/rider/admin roles.
- Wrong role and wrong store/outlet always denied server-side.
- Outlet approval is required before partner operational access.
- Rider approval is required before going online/accepting offers.
- Session refresh, logout, revoke, expiry and app restart.
- Web cookie/CSRF missing and invalid token rejection.
- SecureStore migration success/failure and no insecure fallback.
- Support/admin direct route and direct API access restrictions.
- Accessibility labels, keyboard, OTP autofill and recoverable errors.

## 11. Final output from the implementation agent

Report:
1. Verified public Swiggy evidence with source links and observation dates.
2. Swiggy internals left unknown (do not fill with guesses).
3. Faltu files/components inspected.
4. Exact files changed and rationale.
5. Screenshot or test evidence for each app flow.
6. Test commands and actual results.
7. Unresolved SMS/MFA/provisioning/browser/device dependencies.
8. Severity-ranked issues and release decision by app category.

Do not claim to have implemented or verified changes that did not occur. Start by inspecting current source, then make the smallest architecture-consistent changes and verify them.
