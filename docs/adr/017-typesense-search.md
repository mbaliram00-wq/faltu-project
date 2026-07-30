# ADR-017: Typesense over Elasticsearch for Product Search

**Status:** Superseded by [ADR-029](029-typesense-product-search.md)
**Date:** 2026-07-17
**Last Updated:** 2026-07-25
**Superseded:** 2026-07-25

> **Canonical write-up:** [ADR-029: Typesense for Product Search](029-typesense-product-search.md).
> Architecture detail: [SEARCH_ARCHITECTURE.md](../SEARCH_ARCHITECTURE.md).
> This record is retained for history. Do not implement from this file.

## Context

Product catalog search requires full-text search with typo tolerance, geo-distance filtering, relevance scoring, sub-100ms p95 latency, and minimal operational overhead.

## Decision (historical)

Use **Typesense** for product and store search. Use **OpenSearch** for log analytics. Elasticsearch is not used.

## Why superseded

ADR-029 is the fuller decision record (indexed entities, CDC sync path, deployment shape, alternatives). Prefer ADR-029 + SEARCH_ARCHITECTURE.md.

## Consequences (historical)

- **Gain:** ~20ms p99, typo tolerance, single-binary ops.
- **Lose:** Weaker clustering than Elasticsearch; separate OpenSearch for logs.
