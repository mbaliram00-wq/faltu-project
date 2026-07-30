# ADR-005: Paisa Arithmetic for Financial Calculations

**Status:** Accepted **Date:** 2026-03-25

## Context

JavaScript floating-point arithmetic produces `0.1 + 0.2 = 0.30000000000000004`. In financial calculations, this leads
to settlement discrepancies. Razorpay uses paisa (1 INR = 100 paisa) internally.

## Decision

All monetary values stored and computed as integers in paisa. Display conversion to rupees happens only at the UI layer.
The auditor checks for float arithmetic on financial paths.

## Consequences

- **Gain:** Zero rounding errors. Settlement math is exact. Razorpay amounts align without conversion.
- **Lose:** Every monetary display needs `amount / 100` conversion. Confusion risk for new developers.
- **Enforcement:** Auditor check flags float operations near monetary variables.
