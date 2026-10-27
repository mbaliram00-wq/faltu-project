# FALTU_AUTH_TEST_MATRIX.md

## Test Matrix

### Normal
- [ ] Valid phone + OTP → JWT issued.
- [ ] Refresh token rotation.
- [ ] Logout → refresh fails.

### Failure
- [ ] Invalid phone.
- [ ] Incorrect OTP.
- [ ] Expired OTP.
- [ ] Reused OTP.
- [ ] Missing refresh token.
- [ ] Malformed refresh token.

### Abuse
- [ ] SMS bombing.
- [ ] Double OTP verify (parallel).
- [ ] Role spoofing via dev-login.

### Recovery
- [ ] App restart session restore.
- [ ] Expired tokens.
- [ ] Revoked sessions.
- [ ] Cross-role authorization attempts.

*Note: Test suite was not executed in this pass. Missing tests marked.*
