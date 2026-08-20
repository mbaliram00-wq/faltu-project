# `@faltu/modules/payment`

Stage 1 payments: checkout (idempotent by optional `Idempotency-Key`, replay returns the existing payment), get, idempotent confirm by `gatewayTxId`.

**Documentation:** [docs/modules/payment.md](../../../docs/modules/payment.md)  
**HTTP:** mounted at `/payments` — [docs/API.md](../../../docs/API.md)
