# Rider delivery mobile UX QA checklist

**Status:** Partial — static source review only; execution is pending.

## Required checks on feat/rider-delivery-ux-cockpit-20261119

- [ ] Home cockpit shows online/offline, socket and location confidence in a compact card
- [ ] Offer details preserve expiry and actual server metrics; unavailable values remain hidden
- [ ] Active delivery shows the current leg and server ETA without inventing maps/route geometry
- [ ] Earnings labels distinguish settled, pending and unavailable totals

## Run on a local checkout

```bash
pnpm --filter @faltu/delivery-app build
pnpm --filter @faltu/delivery-app test
pnpm --filter @faltu/delivery-mobile build
pnpm --filter @faltu/delivery-mobile test
```

Then run the repository's rider Maestro regression suite on an Android emulator and a physical low-end Android device. Capture the exact commit SHA and command output.

## Manual Android scenarios

- [ ] 360dp/320dp width, large system font and landscape do not clip the cockpit or offer actions.
- [ ] TalkBack announces availability, socket state, GPS state and offer countdown meaningfully.
- [ ] Offline/connecting/closed socket combinations do not imply the rider is online when server availability is false.
- [ ] Expired offer cannot be accepted, even after the button appears visually available during a render boundary.
- [ ] Offer with no ETA/surge factors does not show fabricated route or earnings data.
- [ ] An active assignment survives app restart; status and primary action are reconciled with the server.
- [ ] Pickup and drop-off map launch use the correct real destination only when destination data exists.
- [ ] Proof feature flag off hides photo flow; OTP remains required for COD/high-value as enforced server-side.
- [ ] COD ambiguous response does not double-collect; rider sees reconciliation state.
- [ ] A pending settlement never displays as paid earnings.

## Release blockers not solved by visual work

- Rider eligibility/KYC policy and server enforcement.
- Approved payout rate card and audited settlement behavior.
- Authorized masked customer contact.
- Cross-role food and grocery E2E, offline/process-death and proof evidence tests.
- Location/battery/frame-time measurement and TalkBack verification.

Do not merge based only on this checklist or static GitHub inspection.
