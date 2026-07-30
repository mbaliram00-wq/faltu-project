# ADR-006: Razorpay over Stripe for Indian Market

**Status:** Accepted **Date:** 2026-03-15

## Context

Indian q-commerce requires UPI (dominant payment method), RuPay cards, and net banking. Stripe's India coverage was
limited at the time of decision. Razorpay is the market leader for Indian payment processing.

## Decision

Razorpay as the PaymentProvider. Webhook-driven payment confirmation. At-least-once delivery from Razorpay requires
idempotent handlers.

## Consequences

- **Gain:** Full UPI support. Strong Indian market coverage. Well-documented webhook system.
- **Lose:** Vendor lock-in to Razorpay API. International expansion requires adding Stripe as a second gateway.
- **Architecture:** Payment service uses a gateway abstraction (`getGateway()`) to allow future multi-gateway support.
