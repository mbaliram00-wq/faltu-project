## Description

<!-- Briefly describe what this PR does -->

## Related Issue

<!-- Link to the issue this PR addresses -->

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update
- [ ] Refactor
- [ ] Performance improvement

## How Has This Been Tested?

- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes
- [ ] `pnpm lint` passes
- [ ] `pnpm build` passes

## Security review

- [ ] No credentials, tokens, private keys, customer PII or production data are committed.
- [ ] Authorization is enforced server-side; negative cross-user/cross-store tests cover changed access paths.
- [ ] New environment variables are documented, validated and have safe production defaults.
- [ ] Database changes preserve tenant/store boundaries and do not expose internal inventory or financial data.
- [ ] Webhooks, retries and money-moving operations remain authenticated and idempotent.
- [ ] CI, dependency review and security checks ran on this exact PR head; failures are explained, not waived.

## Checklist

- [ ] My code follows the project's style guidelines
- [ ] I have added tests that prove my fix/feature works
- [ ] New and existing tests pass locally
