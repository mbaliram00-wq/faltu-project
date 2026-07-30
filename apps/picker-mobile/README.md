# WerOne Picker Mobile (Expo)

**Status: Partial** — Stage 1 Expo shell for dark-store pickers using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token picker   # copy JWT

pnpm --filter @faltu/picker-mobile start
# or: make picker-mobile
```

Physical device:

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/picker-mobile start
```

## Stage 1 scope

- Paste picker JWT (no OTP yet)
- List store queue
- **STORE_ACCEPTED → PICKING → PACKED**

Web twin: `apps/picker-web`. Full product UX (scan, bin map): later —
[docs/apps/picker-packer-app.md](../../docs/apps/picker-packer-app.md).
