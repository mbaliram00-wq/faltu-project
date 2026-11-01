# Phase 7 — Rider GPS, offline recovery and low-end Android reliability

**Date:** 2026-11-01  
**Status:** Code-level hardening and field-test protocol added; physical-device validation remains open.  
**Base:** `master` at `8394ca7d12b7d19ab0ce0170b06ba835c6804f3e`.

## Executive summary

The rider app already has foreground/background GPS, a live-location freshness state, a server-side 5-second throttle, and a 60-second live-location TTL. The remaining gap was not a missing GPS stack; it was loss of sample metadata and an unmeasured field-performance story.

This phase:
- clears the one-shot GPS timeout timer as soon as acquisition resolves/rejects;
- preserves the OS capture timestamp and horizontal accuracy on foreground and native background posts;
- sends the source capture time so the backend can reject a delayed stale/future sample instead of accepting it as a fresh current position;
- removes exact latitude/longitude from debug GPS logs and adds an opt-in, allow-listed diagnostic mode;
- updates the app architecture document to remove false claims about persistent GPS queues, 5-second GPS batching and Firestore location subscriptions;
- adds a repeatable urban/semi-urban/rural low-end Android field protocol.

**Not claimed:** no physical device, battery, low-signal, GPS accuracy, reconnect or p95 performance measurement was run during this code change.

## Verified current behavior

| Area | Code evidence | Actual behavior |
|---|---|---|
| Foreground active delivery | `apps/delivery-mobile/src/useRiderData.ts` | GPS acquisition + one `POST /dispatch/location` every 15 seconds. |
| Foreground idle-online | Same file | GPS acquisition + one location POST every 60 seconds. |
| Native background | `apps/delivery-mobile/src/backgroundLocation.ts` | Started only for an active delivery with foreground/background permission; Expo requests high accuracy, 15-second time interval and 30m distance interval. A foreground notification is used. |
| Server validation | `packages/modules/dispatch/src/validators.ts`, `routes.ts` | Body supports `at`, `accuracy`, speed, heading, battery and vehicle class. `at` is rejected when more than 30 seconds old or 5 seconds in the future. |
| Server throttle and live record | `packages/modules/dispatch/src/location.ts` | One write per rider per 5 seconds; current location KV record expires after 60 seconds without a new write. |
| Availability | `packages/modules/dispatch/src/availability.ts` | Separate online presence record with a 300-second TTL. It is not a GPS history or attendance record. |
| Offline behavior | `apps/delivery-mobile/src/useRiderData.ts`, `backgroundLocation.ts` | GPS samples are not persisted/replayed. A failed background POST is dropped; a later fresh sample may restore live location. Non-terminal order-status taps use a separate in-memory queue. |
| Freshness UI | `apps/delivery-app/src/location-state.ts` | Live/stale/unavailable states are derived from last server-accepted ping age. |

The current route is the unversioned monolith path `POST /dispatch/location`. The aspirational `/v1/location/ingest` architecture in older location-planning documents is not this app's live integration.

## Changes in this PR

### P1 — GPS capture time was not reaching the server
The backend already rejects an optional source timestamp outside its freshness window. The foreground and background clients had been sending only coordinates, bypassing that check. Both now send the original OS capture time as `at`; the server still stamps its own update time on receipt.

This distinction matters: a callback delayed by Android doze/network conditions must not make an old location appear newly captured.

### P1 — GPS accuracy was discarded
Foreground acquisition now returns `accuracyM` and `capturedAt`; the API client sends `accuracy` and `at`. Background callbacks forward accuracy and timestamp when Expo provides them. Missing optional metadata is omitted; the server's existing contract remains backward compatible.

### P2 — successful fixes left a 30-second timer alive
The one-shot timeout was implemented using `Promise.race`, but its timer was not cleared when GPS returned quickly. A rider on a 15-second active-delivery cadence could accumulate unnecessary pending timers. The timer is now cleared in `finally` for success and error.

### P2 — exact coordinates appeared in local GPS debug logs
GPS diagnostics now have a fixed allow-list (permission state, accuracy, acquisition latency, fix age, error code, HTTP status and source). Coordinates, tokens, IDs and free-form native error messages are excluded. Diagnostics remain silent by default in release; a controlled field build can opt in with `EXPO_PUBLIC_GPS_DIAGNOSTICS=true`.

No GPS samples are uploaded to a new analytics endpoint and no additional location history is persisted.

## Offline trade-off — explicit, not hidden

The background task sends one latest fix and does not persist an offline location backlog. This is intentional in this phase: replaying old GPS points can distort live dispatch/customer location, consume mobile storage/data and create additional location-retention obligations.

On a network outage:
1. the failed location POST is dropped;
2. the live server location ages and eventually expires;
3. the rider app shows stale/unavailable location rather than fabricating movement;
4. the next accepted fresh sample restores live location.

**Open limitation:** historical path continuity during a dead zone is not provided. Do not represent it as supported. If Faltu later needs a short local breadcrumb buffer for safety/audit, design a separate bounded, encrypted, consented, expiring store with replay-order and stale-sample rules; do not silently turn the current live-location path into a history service.

## Privacy and operational guardrails

- Never include latitude/longitude, rider id, phone, token, order id or free-form location-provider message in GPS diagnostics.
- Keep `EXPO_PUBLIC_GPS_DIAGNOSTICS` disabled in normal release builds; enable only on a limited QA build and remove/disable it after the test.
- Do not use client-reported `accuracy` as an attendance, pay, fraud or rider-penalty decision. It is untrusted device metadata.
- Do not change dispatch eligibility based on accuracy thresholds in this PR.
- Do not use simulated GPS/spoofing against production.
- Retain no extra GPS history, local fix queue or new telemetry store in this change.

## Field test protocol — mandatory before reliability sign-off

The matrix must be run on physical Android devices; simulator/emulator results do not prove battery, OEM background restrictions, satellite reception or rural connectivity behavior.

### Device and route coverage

Use at least one low-memory/entry-level Android handset and one current mid-range handset. Record make/model, Android version, RAM tier, app build SHA, battery health/power mode, mobile operator and SIM/data mode. Run in Bihar across:
- dense/urban streets with tall buildings;
- semi-urban mixed coverage;
- rural/open-sky route and known network dead zones.

Do not record exact rider/customer home coordinates in the report. Use test-route labels or redacted test points.

### Scenarios per device

| Scenario | Procedure | Evidence |
|---|---|---|
| Cold start / first fix | Force-stop, cold-launch, grant permission, go online from open sky and indoors. Repeat at least 10 times per condition. | App-ready-to-first-accepted-ping p50/p95; GPS acquisition latency p50/p95; timeout/error codes. |
| Active foreground | Run an active test delivery for 60 minutes with app foregrounded. | Ping intervals, server-accepted sample ratio, accuracy distribution, request latency, battery/data delta. |
| Idle online | Stay online without an assignment for 30 minutes. | Verify idle cadence is ~60 seconds and no continuous high-frequency loop runs. |
| Background navigation | Start a test delivery, move app to background/open Maps, run for 60 minutes. | Background task starts, notification visible, callback interval, HTTP success/429/error counts, battery delta. |
| Weak/intermittent data | Repeat a route with weak mobile data and a 2-minute airplane-mode interval. Restore data and continue. | Stale/unavailable UI transition, no stale replay, time to next accepted fix, recovery p50/p95. |
| Permission/GPS changes | Deny permission, permanently deny, turn GPS off, restore permission/services from Settings. | Correct recovery copy, no permission prompt loop, successful retry after user action. |
| Process death / power saver | During a test delivery, background the app, enable OEM battery saver and separately force-stop the app. | Active order restoration, background tracker restart behavior, first accepted fix after relaunch. |
| Accuracy sanity | Compare outdoor stationary samples against known test markers and inspect provider accuracy values; repeat under urban obstruction. | Accuracy p50/p95 and outlier rate; do not assume accuracy radius equals true error. |
| Long-session battery/data | Run a representative 8-hour session with active and idle periods recorded. | Battery percent consumed, foreground/background data MB, thermal throttling and app crash/restart count. |

### Required result sheet

Record each run with:
- device tier/model, Android version, app build SHA and region type;
- scenario id and start/end time (UTC);
- foreground/background mode, permission and battery-saver state;
- GPS acquisition latency, reported accuracy, fix age and result code;
- POST HTTP status, server-accepted vs rejected count, 429 count;
- reconnect recovery time, app crash/restart, battery % and data MB.

Calculate p50/p95 separately by device tier and environment. Do not pool rural dead-zone results with open-sky urban runs.

### Release acceptance

The existing `docs/apps/delivery-app.md` performance values remain targets, not measurements. Sign-off requires:
1. API client + rider mobile unit tests and TypeScript builds pass;
2. no location payload is accepted as fresh when the source capture timestamp exceeds the server freshness window;
3. foreground/background accuracy and capture time appear in server read-back for a test rider, without any coordinates in diagnostics;
4. no timeout timer remains after a fast fix;
5. no duplicate/looping permission prompts, no stuck spinner and no false live state after network loss;
6. low-end Android test results meet the stated app targets or an explicit, evidence-backed target adjustment is approved;
7. battery/data results and remaining OEM-specific failures are documented by QA.

## Verification status for this PR

- Added tests: GPS successful-fix timer cleanup; timeout cleanup; GPS diagnostic redaction; background sample metadata and invalid coordinate rejection; API-client telemetry body and legacy caller compatibility.
- Required commands (not run in this connector-only environment):
  - `pnpm vitest run apps/delivery-mobile/src/gps.test.ts apps/delivery-mobile/src/backgroundLocationTask.test.ts packages/api-client/src/api-client.test.ts`
  - `pnpm --filter @faltu/api-client build`
  - `pnpm --filter @faltu/delivery-mobile test`
  - `pnpm --filter @faltu/delivery-mobile build`
- No physical-device field test has been run. CI must execute these checks before the PR can be marked ready.

