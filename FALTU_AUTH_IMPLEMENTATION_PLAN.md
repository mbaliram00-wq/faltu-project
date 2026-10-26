# FALTU_AUTH_IMPLEMENTATION_PLAN.md

## Phased Tasks

### Phase 1 — P0 & P1 Fixes
1. **P0 - Logout/Refresh Revocation.** Server first, then buyer logout body. Test: logout, refresh must 401.
2. **P1 - Buyer Refresh Field + TTL.** Fix `{ refreshToken }` to `{ token }`. Assert request body in tests. Fix `TOKEN_TTL_MS` to 24h.
3. **P1 - Canonicalize Phone.** Call `toPhoneE164` in `normalizePhone`. Add test for `9876543210` vs `+919876543210`.
4. **P1 - Atomic OTP Consume + HMAC.** GETDEL + HMAC. One unit test for double-verify.

### Phase 2 — P2/P3 Fixes
- Fix verify buyer row creation.
- Fix SMS webhook failure handling.
- Update `IMPLEMENTATION_STATUS.md` and `AuthScreen.tsx` comments.
- No staff-OTP project. No Swiggy UI clone of unknown screens.
