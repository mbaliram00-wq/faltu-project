# Faltu Support Mobile (Expo)

**Status: Partial** — Stage 1 Expo CS shell using `@faltu/api-client`.

## Run

```bash
make dev
# monolith needs AUTH_DEV_LOGIN=1 for POST /auth/dev-login

pnpm --filter @faltu/support-mobile start
# or: make support-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/support-mobile start
```

## Auth

In-memory opaque bearer session only — no paste field, no AsyncStorage. Local builds show **Dev sign in (seed support)** on the auth screen; it mints via `POST /auth/dev-login` (dead in production unless `AUTH_DEV_LOGIN=1`).

## Layout

- Width `>= 900`: sidebar (Overview · Orders · Dispatch · Returns · Cases · Welfare · Alerts) + search
- Width `< 900`: header + 5-tab bar (Home · Orders · Cases · Dispatch · More)

## Stage 1 scope

- Overview: needs-attention list, KPI cards (navigate to tabs), API health
- Orders: lookup, cancel/refund with confirm, related cases
- Cases: status chips, reply, resolve/reopen/close with confirm
- Dispatch: rider loads + job lookup
- Returns: approve/reject with confirm
- Welfare: rider statutory accrual lookup
- Alerts: mark read / mark all read

Web twin: `apps/support-web`. Full product UX: later phases.
