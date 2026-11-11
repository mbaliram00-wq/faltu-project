# Restaurant Partner App — Device QA Matrix

Run: 2026-11-04 · Branch `master` @ 2d91edca · Device: pending reconnect (moto g85 5G seen earlier, Android 16, arm64-v8a, 86 GB free, USB)

## Change inventory → test mapping

Recent `apps/restaurant-mobile` changes (Expo SDK 58 chain, master):

| Commit | Change | Test target |
|---|---|---|
| 13e80c02 | Expo 58 upgrade (all mobile apps) | Build, install, launch, full smoke |
| d4cea268 | Android React host factory (SDK 58) | Launch (no native crash/root view fail) |
| 11baf6b4 | `src/push.ts` permission normalization | Notification permission grant/deny, label in More |
| 2f98a334 | expo-asset peer for expo-audio | Boot, ringer chime on new order |
| ffb94f75 | metro package-exports (RN 0.88) | Release bundle usability (all screens render, no resolution errors) |
| 91580d52 | app.json/package.json peer+config sync | `npx expo-doctor`-equivalent: app boots, manifest consistent |
| 1afb4629 | ScrollView ref typing | More-tab anchor scroll behavior |

Pre-existing but exercised flows (README-documented scope): OTP login (SMS webhook receiver/localhost:3999), JWT paste fallback, intake pause/resume, owner hub report, orders board buckets+filters, accept(prep minutes)/start prep/mark ready/refuse(handled server-side 86 dialog)/handover code, KOT print share, menu add/edit/86/restock-all, ratings tab, outlets switch, alerts mute, theme, lang, sign-out.

## Backend config used (dev, localhost only)

- Postgres 17 `:5434/faltudb` (docker), Redis 7 `:6379` (docker)
- Monolith `:3000` + ws-gateway `:3001` (host `tsx`, `RATE_LIMIT_MAX=100000`, `AUTH_DEV_LOGIN=1`, `SMS_WEBHOOK_URL=http://127.0.0.1:3999/sms`)
- SMS receiver `:3999` capturing OTP codes to `/tmp/opencode/sms-otp.log`
- Device wiring: `adb reverse tcp:3000 tcp:3000` + `tcp:3001 tcp:3001` (localhost baked into release bundle)
- Test account: seeded partner `+918888888888` (OTP role=partner) — verified working over API

## Statuses

To be filled during execution. PASS requires on-device evidence.

| # | Flow | Status | Evidence |
|---|---|---|---|
| T1 | Build assembleRelease from current code | PENDING | gradle.log |
| T2 | Install + launch, no crash | PENDING | adb logs + screenshots |
| T3 | OTP login (send/verify) on device | PENDING | sms log + screenshot |
| T4 | OTP resend cooldown + wrong code error | PENDING | |
| T5 | Unauthorized/other-role login error | PENDING | |
| T6 | Session persistence (restart keeps token) | PENDING | |
| T7 | Orders board + buckets/filters | PENDING | screenshot |
| T8 | Accept order (prep minutes prompt) | PENDING | |
| T9 | Start preparing → mark ready | PENDING | |
| T10 | Refuse with reason + dup-tap guard | PENDING | |
| T11 | New-order ringer + push permission | PENDING | |
| T12 | Menu add/edit/86/restock | PENDING | |
| T13 | Intake pause/resume | PENDING | |
| T14 | Owner's Hub dashboards/ranges | PENDING | |
| T15 | Ratings + feedback | PENDING | |
| T16 | KOT print/share | PENDING | |
| T17 | More: outlets/alerts/theme/lang/signout | PENDING | |
| T18 | Offline/timeout/reconnect recovery | PENDING | |
| T19 | Background/foreground, force-kill relaunch | PENDING | |
| T20 | Back button, keyboard, rotation | PENDING | screen sizes |
| T21 | Crash scan (adb logcat) | PENDING | logcat excerpts |
| T22 | Sensitive-data leak scan (logs/notifs) | PENDING | |

## Known blockers so far

1. `docker-compose.yml` monolith svc: stale image (needs `docker compose build monolith` if used; host `tsx` used instead).
2. Root `.env` not `source`-able: multiline CORS_ORIGINS + unquoted `<your-webhook-secret>` placeholders (broke `source`, lost SMS_WEBHOOK_URL silently). Workaround: explicit env vars.
3. Repo has two dev DB URLs (root `.env` → `faltudb_demo`, `packages/db/.env` → `faltudb`) — schema drift found on `faltudb`, fixed with `prisma db push` after user consent + reseed. Needs attention in docs/DATA_MIGRATION.md owners.
4. Physical device went off USB mid-run — reconnect required to continue (QA will resume at install step).
