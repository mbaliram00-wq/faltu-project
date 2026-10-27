# 12 — Substitution UX

**Status:** Partial

FACT (`picker-mobile/src/lib/substitution.ts`):

- Candidates from `GET /orders/:id/substitute-candidates` with score and price.
- Allowed only while order is `PICKING` (comment: backend enforces).
- No customer preference field. UI must not say "customer allows substitutes".
- Price delta is computed. Out-of-stock candidates are not candidates (`inStock`).
- Decision stays with the picker.

Boundaries (RECOMMENDATION, confidence high because of missing preference data):

| Mode | Allowed now? |
|---|---|
| Manual picker choice | yes, picker-mobile and partner detail while `PICKING` |
| Rule-based auto | no |
| AI recommend | score exists; still human confirm |
| Auto-approve | **no**. No customer rule. Refund/partial is a money path |

Shipped on partner detail: Replace loads `suggestSubstituteCandidates`, shows up to 5, confirms, then `substituteOrderItem`. Only while `PICKING`. Does not claim customer consent. Auto-approve still forbidden.

Safe boundary: human confirms, price delta visible, in-stock only, PICKING only, no claim of customer consent.
