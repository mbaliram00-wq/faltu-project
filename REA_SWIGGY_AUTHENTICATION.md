# REA_SWIGGY_AUTHENTICATION.md

## Observability & Evidence Report

### Swiggy Partner & Rider Authentication

**VERIFIED (Public Citations):**
- Swiggy Owner app: Phone-first, no app passwords. App Store listing.
- Swiggy Partner App 5.44.0: "New OTP login flow - Whatsapp Consent for communication" (APKMirror Changelog).
- Public walkthrough: Enter registered mobile number or email → Fill in OTP → Dashboard.
- Swiggy Delivery Partner App: Phone-first marketing copy.

**INFERRED:**
- Role is decided by what the number is registered to, never client-entered.
- OTP is short-lived, single-use, and hashed at rest.

**UNKNOWN:**
- Consumer app launch flow, OTP length, resend seconds, expiry copy, new vs returning user, logout, account switch, permission prompts, network retry. Screenshots were not supplied. No Swiggy APIs were probed.
