# Rider delivery mobile UX QA checklist

**Status:** Partial — source-level review only; execution remains blocked by GitHub Actions runner allocation and unavailable local/device execution.

## Static acceptance checks on `feat/rider-delivery-ux-cockpit-20261119`

- [ ] Home has one operational cockpit (online/offline, socket/polling, GPS confidence, exceptional state); no duplicated status row.
- [ ] Offer ETA/surge metrics are grouped only when real values exist; expiry and server accept/decline guards remain intact.
- [ ] Active delivery uses one destination card, switches pickup/drop-off from the current phase and shows only the server ETA; no duplicate summary or fake route geometry.
- [ ] Earnings labels distinguish “Settled”, pending settlement and unavailable in both EN/HI.
- [ ] EN/HI dictionary key parity and interpolation token tests include `earnings.settled`.

## Run on an isolated local checkout

```bash
pnpm --filter @faltu/delivery-app build
pnpm --filter @faltu/delivery-app test
pnpm --filter @faltu/delivery-mobile build
pnpm --filter @faltu/delivery-mobile test
```

Run `pnpm test:integration` only with the repository's guarded, dedicated disposable `TEST_DATABASE_URL` and isolated Redis. Never use a development/shared/production database. Run `pnpm verify` after focused checks.

Then run the existing rider Maestro flows: `smoke.yaml`, `p0-regression.yaml`, `persistence.yaml`, and `dev-offer.yaml` only when a valid PACKED order fixture exists. Capture exact SHA, environment and command output.

## Manual Android scenarios

- [ ] Narrow 320/360 dp widths, large system font and landscape do not clip cockpit or offer actions.
- [ ] TalkBack announces availability, socket state, GPS confidence and countdown clearly in EN/HI.
- [ ] Offline/connecting/closed socket states never imply server-confirmed online availability when false.
- [ ] Expired offer cannot be accepted; duplicate taps cannot create duplicate assignment.
- [ ] Offers missing ETA/surge factors do not show fabricated distance, route or rider earnings.
- [ ] Active assignment is restored after process death and reconciled against server truth.
- [ ] Pickup/drop-off map handoff uses the correct actual destination only when API destination data exists.
- [ ] Pickup-handover flag remains off until restaurant and grocery store/rider device flows are proven.
- [ ] Photo-proof flag remains off until camera permission denial/revocation, timeout, retry, process death, order binding and private read authorization pass on device/server.
- [ ] OTP remains enforced for COD/high-value orders; COD ambiguous responses do not double-collect.
- [ ] Pending settlement never displays as paid/settled earnings.

## Release blockers outside this UI PR

- Legal/Operations-approved rider eligibility and private KYC boundary.
- Provider-backed masked customer call relay.
- Approved versioned rider rate card and historical reconciliation.
- Runner-backed integration/security/mobile CI and physical Android/TalkBack/GPS/battery tests.

Do not merge on static review or empty-step CI failures.
