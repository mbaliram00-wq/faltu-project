# Security Report

Status: Partial (static + build verification only)

## Findings
- Cleartext traffic enabled (DEF-002).
- Legacy storage permissions (DEF-003).
- apiBaseUrl localhost fallback (DEF-004).
- allowBackup=true with secure store backup rules (verify exclusion of tokens).
- Token/OTP actual values not printed (not inspected).

## Not verified
- SecureStore/AsyncStorage token persistence at runtime
- Logout cleanup
- Auth failure handling
- Permission denial fallback
- Deep-link handling